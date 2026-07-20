import { AgentPeer } from "./webrtcPeer.js";

// These string values must stay in sync with server/src/messageTypes.js —
// duplicated here (rather than imported) because the client is served as
// static files and can't reach across into the server's source folder.
const MessageType = {
  JOIN: "join",
  OFFER: "offer",
  ANSWER: "answer",
  ICE_CANDIDATE: "ice-candidate",
  STATUS: "status",
  REQUEST_SCREEN_SHARE: "request-screen-share",
  SESSION_TAKEN_OVER: "session-taken-over",
  AGENT_JOINED: "agent-joined",
  ERROR: "error"
};

// --- Config -----------------------------------------------------------
const params = new URLSearchParams(window.location.search);
const sessionId = params.get("session") || "test-session-123";
const SIGNALING_URL = params.get("wsUrl") || "wss://app.techtechtech.cc.cd/ws";
// The signaling server also serves plain HTTP endpoints (like /api/send-invite)
// on the same host/port — derive that base URL from the WebSocket one.
const API_BASE_URL = SIGNALING_URL.replace(/^ws/, "http").replace(/\/ws$/, "");

// --- DOM ----------------------------------------------------------------
const remoteVideo = document.getElementById("remoteVideo");
const annotationCanvas = document.getElementById("annotationCanvas");
const canvasCtx = annotationCanvas.getContext("2d");
const videoWaitingContent = document.getElementById("video-waiting-content");
const statusEl = document.getElementById("status");
const connectionStatusText = document.getElementById("connection-status-text");
const sessionIdLabel = document.getElementById("session-id-label");
const inviteStatusEl = document.getElementById("invite-status");
const custContactInput = document.getElementById("cust-contact");
const custPhoneInput = document.getElementById("cust-phone");

const toolToggleBtn = document.getElementById("tool-toggle-btn");
const toolToggleText = document.getElementById("tool-toggle-text");
const toolToggleIcon = document.getElementById("tool-toggle-icon");
const requestScreenBtn = document.getElementById("request-screen-btn");

const indCam = document.getElementById("ind-cam");
const indScreen = document.getElementById("ind-screen");
const indCamText = document.getElementById("ind-cam-text");
const indScreenText = document.getElementById("ind-screen-text");

let peer = null;
let ws = null;

// --- Annotation state ---------------------------------------------------
let currentTool = "pointer"; // "pointer" | "draw"
let isDrawing = false;
let currentStrokeId = null;

sessionIdLabel.textContent = `Session: ${sessionId}`;
toolToggleBtn.style.borderColor = "var(--lime)";
toolToggleBtn.style.color = "var(--lime)";

function setStatus(text) {
  statusEl.textContent = text;
}

function setConnectionBadge(text) {
  connectionStatusText.textContent = text;
}

// --- WebSocket signaling --------------------------------------------------
function connectSignaling() {
  ws = new WebSocket(SIGNALING_URL);

  ws.onopen = () => {
    ws.send(JSON.stringify({ type: MessageType.JOIN, sessionId, role: "agent" }));
  };

  ws.onmessage = async (event) => {
    const msg = JSON.parse(event.data);

    switch (msg.type) {
      case MessageType.OFFER: {
        // A second offer mid-session means a handoff happened (new device
        // scanned the QR and joined) — close the old connection cleanly
        // before switching to the new one.
        if (peer) peer.close();

        peer = new AgentPeer(sendSignal, onRemoteVideo);
        await peer.handleOffer(msg.payload);
        setStatus("Connected — receiving live stream.");
        setConnectionBadge("Live");
        videoWaitingContent.style.display = "none";
        break;
      }
      case MessageType.ICE_CANDIDATE:
        if (peer) await peer.handleRemoteIceCandidate(msg.payload);
        break;
      case MessageType.STATUS:
        updateTrackIndicators(msg.payload);
        break;
      case MessageType.ERROR:
        console.error("Signaling error:", msg.message);
        break;
    }
  };

  ws.onclose = () => {
    setStatus("Disconnected from support server.");
    setConnectionBadge("Offline");
  };
  ws.onerror = (err) => console.error("WebSocket error", err);
}

function sendSignal(msg) {
  ws.send(JSON.stringify({ ...msg, sessionId }));
}

function onRemoteVideo(stream) {
  remoteVideo.srcObject = stream;
}

function updateTrackIndicators({ cam, screen }) {
  setIndicator(indCam, indCamText, cam, "Active", "Inactive");
  setIndicator(indScreen, indScreenText, screen, "Active", "Inactive");
  if (screen) {
    requestScreenBtn.classList.remove("pending");
  }
}

function setIndicator(dotEl, textEl, isActive, onLabel, offLabel) {
  dotEl.classList.toggle("active", isActive);
  dotEl.classList.toggle("inactive", !isActive);
  textEl.textContent = isActive ? onLabel : offLabel;
}

// --- Annotation canvas sizing --------------------------------------------
function syncCanvasSize() {
  annotationCanvas.width = annotationCanvas.clientWidth;
  annotationCanvas.height = annotationCanvas.clientHeight;
}

function normalizedCoords(e) {
  const rect = annotationCanvas.getBoundingClientRect();
  // Supports both mouse and touch events.
  const clientX = e.touches ? e.touches[0].clientX : e.clientX;
  const clientY = e.touches ? e.touches[0].clientY : e.clientY;
  return {
    x: (clientX - rect.left) / rect.width,
    y: (clientY - rect.top) / rect.height
  };
}

// --- Pointer tool: quick tap, fades on the customer's side ---------------
annotationCanvas.addEventListener("click", (e) => {
  if (!peer || currentTool !== "pointer") return;
  const { x, y } = normalizedCoords(e);
  peer.sendAnnotation({ tool: "pointer", x, y });
  drawLocalPointer(x, y);
});

function drawLocalPointer(x, y) {
  syncCanvasSize();
  const px = x * annotationCanvas.width;
  const py = y * annotationCanvas.height;
  const radius = 10;

  canvasCtx.beginPath();
  canvasCtx.arc(px, py, radius, 0, Math.PI * 2);
  canvasCtx.fillStyle = "rgba(163, 230, 53, 0.9)"; // lime green — pointer tool
  canvasCtx.fill();

  // Only clear the small region the dot occupied — NOT the whole canvas —
  // so a persistent freehand drawing elsewhere on the canvas isn't wiped out.
  const pad = radius + 4;
  setTimeout(() => canvasCtx.clearRect(px - pad, py - pad, pad * 2, pad * 2), 1500);
}

// --- Draw tool: freehand strokes, auto-fade 5s after finishing -------------
let currentStrokeBounds = null; // {minX, minY, maxX, maxY} in normalized (0-1) coords

function expandBounds(x, y) {
  if (!currentStrokeBounds) {
    currentStrokeBounds = { minX: x, minY: y, maxX: x, maxY: y };
  } else {
    currentStrokeBounds.minX = Math.min(currentStrokeBounds.minX, x);
    currentStrokeBounds.minY = Math.min(currentStrokeBounds.minY, y);
    currentStrokeBounds.maxX = Math.max(currentStrokeBounds.maxX, x);
    currentStrokeBounds.maxY = Math.max(currentStrokeBounds.maxY, y);
  }
}

function startStroke(e) {
  if (!peer || currentTool !== "draw") return;
  isDrawing = true;
  currentStrokeId = `${Date.now()}-${Math.random()}`;
  currentStrokeBounds = null;
  syncCanvasSize();

  const { x, y } = normalizedCoords(e);
  expandBounds(x, y);
  canvasCtx.strokeStyle = "rgba(255, 106, 0, 0.9)"; // bright orange — draw tool
  canvasCtx.lineWidth = 3;
  canvasCtx.lineCap = "round";
  canvasCtx.lineJoin = "round";
  canvasCtx.beginPath();
  canvasCtx.moveTo(x * annotationCanvas.width, y * annotationCanvas.height);

  peer.sendAnnotation({ tool: "draw", phase: "start", x, y, strokeId: currentStrokeId });
}

function continueStroke(e) {
  if (!isDrawing || !peer) return;
  const { x, y } = normalizedCoords(e);
  expandBounds(x, y);
  canvasCtx.lineTo(x * annotationCanvas.width, y * annotationCanvas.height);
  canvasCtx.stroke();
  peer.sendAnnotation({ tool: "draw", phase: "move", x, y, strokeId: currentStrokeId });
}

function endStroke(e) {
  if (!isDrawing || !peer) return;
  isDrawing = false;
  const { x, y } = normalizedCoords(e);
  peer.sendAnnotation({ tool: "draw", phase: "end", x, y, strokeId: currentStrokeId });
  currentStrokeId = null;

  // Fade this stroke out 5 seconds after it's finished — clear just its own
  // bounding box (with padding for line width) so other strokes/markup
  // drawn elsewhere on the canvas aren't affected.
  if (currentStrokeBounds) {
    const bounds = currentStrokeBounds;
    const w = annotationCanvas.width;
    const h = annotationCanvas.height;
    const pad = 10;
    const clearX = bounds.minX * w - pad;
    const clearY = bounds.minY * h - pad;
    const clearW = (bounds.maxX - bounds.minX) * w + pad * 2;
    const clearH = (bounds.maxY - bounds.minY) * h + pad * 2;
    setTimeout(() => canvasCtx.clearRect(clearX, clearY, clearW, clearH), 5000);
  }
  currentStrokeBounds = null;
}

annotationCanvas.addEventListener("mousedown", startStroke);
annotationCanvas.addEventListener("mousemove", continueStroke);
annotationCanvas.addEventListener("mouseup", endStroke);
annotationCanvas.addEventListener("mouseleave", endStroke);
annotationCanvas.addEventListener("touchstart", (e) => { e.preventDefault(); startStroke(e); });
annotationCanvas.addEventListener("touchmove", (e) => { e.preventDefault(); continueStroke(e); });
annotationCanvas.addEventListener("touchend", (e) => { e.preventDefault(); endStroke(e); });

// --- Invite link generation -------------------------------------------------
function buildCustomerLink() {
  // In production this becomes a signed, single-use JWT link (see docs/ROADMAP.md Stage 3).
  const endUserOrigin = params.get("customerOrigin") || "http://localhost:5500";
  const url = new URL(endUserOrigin);
  url.searchParams.set("session", sessionId);
  url.searchParams.set("wsUrl", SIGNALING_URL);
  return url.toString();
}

function setInviteStatus(text) {
  inviteStatusEl.textContent = text;
  inviteStatusEl.style.display = "block";
}

// --- QR handoff -------------------------------------------------------------
// Renders the same customer link as a scannable QR code, gated behind a
// consent acknowledgment so whoever is about to scan understands what
// they're joining. When a new device scans it and joins, the server
// notifies the old device to gracefully stand down (see server/src/hub.js
// handleJoin and clients/end-user/main.js handleSessionTakenOver) — the
// agent's own video view switches over automatically once the new device's
// offer arrives.
window.showHandoffQR = function () {
  // Always reset to the consent step when opening — never skip it, even if
  // it was already accepted earlier in this session.
  document.getElementById("handoff-step-consent").classList.remove("hidden-step");
  document.getElementById("handoff-step-qr").classList.add("hidden-step");
  document.getElementById("handoff-modal").classList.add("open");
};

window.acceptHandoffConsent = function () {
  const link = buildCustomerLink();
  const qr = qrcode(0, "M"); // typeNumber 0 = auto-size, error correction level M
  qr.addData(link);
  qr.make();

  const qrContainer = document.getElementById("qr-container");
  qrContainer.innerHTML = qr.createSvgTag({ cellSize: 5, margin: 2 });

  document.getElementById("handoff-step-consent").classList.add("hidden-step");
  document.getElementById("handoff-step-qr").classList.remove("hidden-step");
};

window.closeHandoffModal = function () {
  document.getElementById("handoff-modal").classList.remove("open");
};

window.sendInvite = async function (channel) {
  const link = buildCustomerLink();
  const target = channel === "SMS" ? custPhoneInput.value : custContactInput.value;

  if (!target || !target.trim()) {
    setInviteStatus(`Please enter a ${channel === "SMS" ? "mobile number" : "email address"} first.`);
    return;
  }

  if (channel === "Email") {
    setInviteStatus("Sending email...");
    try {
      const response = await fetch(`${API_BASE_URL}/api/send-invite`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          channel: "email",
          to: target,
          customerName: custNameInput.value,
          sessionLink: link
        })
      });
      const result = await response.json();

      if (result.ok) {
        setInviteStatus(`Email sent to ${target}.`);
      } else {
        setInviteStatus(`Email failed to send: ${result.error}`);
      }
    } catch (err) {
      setInviteStatus(`Couldn't reach the server to send the email (${err.message}). Copying the link instead.`);
      await copyLinkToClipboard(link);
    }
    return;
  }

  // SMS delivery isn't wired up yet — see docs/ROADMAP.md Stage 2. Fall back
  // to copy-to-clipboard so the agent can still send it manually for now.
  await copyLinkToClipboard(link);
  setInviteStatus(
    `Link copied to clipboard. Send it to ${target} via SMS — automatic SMS delivery is a backend feature we haven't built yet (see docs/ROADMAP.md Stage 2).`
  );
};

async function copyLinkToClipboard(link) {
  try {
    await navigator.clipboard.writeText(link);
  } catch {
    // Clipboard API can fail without a user gesture/HTTPS context — link is still generated above.
  }
}

// --- Control bar actions ----------------------------------------------------
const POINTER_ICON = `<circle cx="8" cy="12" r="2.75" fill="currentColor" stroke="none"/><circle cx="16" cy="12" r="2.75" fill="currentColor" stroke="none"/>`;
const DRAW_ICON = `<path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/>`;

window.toggleDrawMode = function () {
  currentTool = currentTool === "pointer" ? "draw" : "pointer";
  toolToggleText.textContent = currentTool === "pointer" ? "Pointer Mode" : "Draw Mode";
  annotationCanvas.style.cursor = currentTool === "draw" ? "crosshair" : "pointer";
  toolToggleIcon.innerHTML = currentTool === "pointer" ? POINTER_ICON : DRAW_ICON;
  toolToggleBtn.classList.toggle("tool-active", currentTool === "draw");
  toolToggleBtn.style.borderColor = currentTool === "pointer" ? "var(--lime)" : "var(--orange)";
  toolToggleBtn.style.color = currentTool === "pointer" ? "var(--lime)" : "var(--orange)";
};

window.clearAnnotations = function () {
  syncCanvasSize();
  canvasCtx.clearRect(0, 0, annotationCanvas.width, annotationCanvas.height);
  if (peer) peer.sendAnnotation({ tool: "clear" });
};

window.simulateRequest = function () {
  // Not actually a simulation — sends a real request to the customer's page,
  // which shows them a prominent banner + vibration prompting them to switch.
  sendSignal({ type: MessageType.REQUEST_SCREEN_SHARE, payload: {} });
  setInviteStatus("Screen share request sent to customer.");
  requestScreenBtn.classList.add("pending");
  // Fallback: clear the pending state after a while even if the customer
  // never responds, so the button doesn't pulse forever.
  setTimeout(() => requestScreenBtn.classList.remove("pending"), 20000);
};

window.terminateWebRTCSession = function () {
  if (peer) peer.close();
  if (ws) ws.close();

  remoteVideo.srcObject = null;
  videoWaitingContent.style.display = "flex";
  setStatus("Session ended.");
  setConnectionBadge("Offline");
};

window.takeSnapshot = function () {
  if (!remoteVideo.videoWidth) {
    setInviteStatus("No active video to snapshot yet.");
    return;
  }
  const canvas = document.createElement("canvas");
  canvas.width = remoteVideo.videoWidth;
  canvas.height = remoteVideo.videoHeight;
  canvas.getContext("2d").drawImage(remoteVideo, 0, 0);

  // For now, downloads locally. Sending via SMS/email is a backend endpoint
  // we'll add once this loop is confirmed working — see docs/ROADMAP.md Stage 2.
  const link = document.createElement("a");
  link.download = `snapshot-${Date.now()}.png`;
  link.href = canvas.toDataURL("image/png");
  link.click();
};

connectSignaling();
