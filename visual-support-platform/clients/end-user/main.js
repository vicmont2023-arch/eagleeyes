import { getBackCameraStream, getScreenShareStream } from "./mediaCapture.js";
import { EndUserPeer } from "./webrtcPeer.js";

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

// --- i18n -----------------------------------------------------------------
// English + Spanish for launch. Add more languages here as needed —
// every UI string routes through t(key), so adding a language is just
// adding another object below, no other code changes required.
const STRINGS = {
  en: {
    brandTitle: "eagleEye Support",
    useCameraBtn: "Use Back Camera",
    shareScreenBtn: "Share My Screen",
    screenShareBannerText: "Your agent has requested you switch to screen share.",
    connectingWaiting: "Connecting you with support...",
    waitingAgent: "Connected. Waiting for agent...",
    agentConnected: "Agent connected — sharing live.",
    disconnected: "Disconnected from support server.",
    screenCancelled: "Screen share cancelled or unavailable.",
    switchedCamera: "Switched to camera.",
    switchedScreen: "Switched to screen share.",
    requestingConnection: "Requesting connection to agent...",
    sessionMovedElsewhere: "This session was moved to another device.",
    cameraPriming: "Your browser will now ask to use your camera — please tap Allow to continue.",
    screenPriming: "Your browser will now ask you to pick what to share — please choose your screen and tap Share.",
    cameraDeniedHelp: "Camera access was turned off. Tap the camera icon in your browser's address bar, allow access, then try again.",
    screenSharingText: "You're sharing your screen",
    screenPausedText: "Screen sharing paused",
    pauseBtn: "Pause",
    resumeBtn: "Resume",
    stopBtn: "Stop",
    screenShareNotSupported: "Screen sharing isn't available on this device's browser — try from a computer instead."
  },
  es: {
    brandTitle: "Soporte eagleEye",
    useCameraBtn: "Usar Cámara Trasera",
    shareScreenBtn: "Compartir Mi Pantalla",
    screenShareBannerText: "Tu agente te ha pedido que cambies a compartir pantalla.",
    connectingWaiting: "Conectándote con soporte...",
    waitingAgent: "Conectado. Esperando al agente...",
    agentConnected: "Agente conectado — compartiendo en vivo.",
    disconnected: "Desconectado del servidor de soporte.",
    screenCancelled: "Uso compartido de pantalla cancelado o no disponible.",
    switchedCamera: "Cambiado a la cámara.",
    switchedScreen: "Cambiado a compartir pantalla.",
    requestingConnection: "Solicitando conexión con el agente...",
    sessionMovedElsewhere: "Esta sesión se transfirió a otro dispositivo.",
    cameraPriming: "Tu navegador te pedirá permiso para usar la cámara — toca Permitir para continuar.",
    screenPriming: "Tu navegador te pedirá elegir qué compartir — elige tu pantalla y toca Compartir.",
    cameraDeniedHelp: "El acceso a la cámara está desactivado. Toca el ícono de cámara en la barra de direcciones, permite el acceso, e inténtalo de nuevo.",
    screenSharingText: "Estás compartiendo tu pantalla",
    screenPausedText: "Uso compartido de pantalla en pausa",
    pauseBtn: "Pausar",
    resumeBtn: "Reanudar",
    stopBtn: "Detener",
    screenShareNotSupported: "Compartir pantalla no está disponible en el navegador de este dispositivo — intenta desde una computadora."
  }
};

let currentLang = localStorage.getItem("eagleeye_lang") || (navigator.language.startsWith("es") ? "es" : "en");
let lastStatusKey = "connectingWaiting";

function t(key) {
  return STRINGS[currentLang][key] || key;
}

// --- Config -----------------------------------------------------------
// In production this comes from the signed session link (?session=... plus a token).
const params = new URLSearchParams(window.location.search);
const sessionId = params.get("session") || "test-session-123";
const SIGNALING_URL = params.get("wsUrl") || "wss://app.techtechtech.cc.cd/ws";

// --- DOM ----------------------------------------------------------------
const localVideo = document.getElementById("localVideo");
const statusEl = document.getElementById("status");
const brandTitleEl = document.getElementById("brand-title");
const startCameraBtn = document.getElementById("startCameraBtn");
const startScreenBtn = document.getElementById("startScreenBtn");
const screenShareBanner = document.getElementById("screen-share-banner");
const pointerOverlay = document.getElementById("pointerOverlay");
const overlayCtx = pointerOverlay.getContext("2d");
const langEnBtn = document.getElementById("lang-en");
const langEsBtn = document.getElementById("lang-es");
const permissionPriming = document.getElementById("permission-priming");
const videoViewport = document.querySelector(".video-viewport");
const screenStatusBar = document.getElementById("screen-status-bar");
const screenStatusText = document.getElementById("screen-status-text");
const pauseScreenBtn = document.getElementById("pauseScreenBtn");
const stopScreenBtn = document.getElementById("stopScreenBtn");

let peer = null;
let ws = null;
let hasStartedPublishing = false;
let currentMode = null; // "camera" | "screen"
let activeStream = null; // tracked so we can stop it cleanly on handoff
let screenPaused = false;

function setStatus(key) {
  lastStatusKey = key;
  statusEl.textContent = t(key);
}

function applyStaticText() {
  brandTitleEl.textContent = t("brandTitle");
  startCameraBtn.textContent = t("useCameraBtn");
  startScreenBtn.textContent = t("shareScreenBtn");
  screenShareBanner.textContent = t("screenShareBannerText");
  statusEl.textContent = t(lastStatusKey);
  langEnBtn.classList.toggle("active", currentLang === "en");
  langEsBtn.classList.toggle("active", currentLang === "es");
  pauseScreenBtn.textContent = screenPaused ? t("resumeBtn") : t("pauseBtn");
  stopScreenBtn.textContent = t("stopBtn");
  if (currentMode === "screen") {
    screenStatusText.textContent = screenPaused ? t("screenPausedText") : t("screenSharingText");
  }
  const note = document.getElementById("screen-not-supported-note");
  if (note) note.textContent = t("screenShareNotSupported");
}

window.setLanguage = function (lang) {
  currentLang = lang;
  localStorage.setItem("eagleeye_lang", lang);
  applyStaticText();
};

applyStaticText();

// getDisplayMedia() doesn't exist on mobile browsers (Android Chrome, iOS
// Safari) at all — it's a desktop-only web API. Rather than let the button
// fail with a confusing error on phones, detect this up front and disable
// it with a clear explanation instead.
if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
  startScreenBtn.style.display = "none";
  const note = document.createElement("p");
  note.id = "screen-not-supported-note";
  note.style.cssText = "font-size: 0.75rem; color: var(--text-muted); text-align: center; margin-top: 0.5rem;";
  note.textContent = t("screenShareNotSupported");
  document.querySelector(".btn-row").insertAdjacentElement("afterend", note);
}

// --- Annotation rendering -------------------------------------------------
// Renders whatever the agent sends: a fading pointer tap, a persistent
// freehand stroke (built up over "start"/"move" messages), or a full clear.
function syncOverlaySize() {
  pointerOverlay.width = localVideo.clientWidth;
  pointerOverlay.height = localVideo.clientHeight;
}

let currentDrawBounds = null; // {minX, minY, maxX, maxY} in normalized (0-1) coords, tracked per in-progress stroke

function expandDrawBounds(x, y) {
  if (!currentDrawBounds) {
    currentDrawBounds = { minX: x, minY: y, maxX: x, maxY: y };
  } else {
    currentDrawBounds.minX = Math.min(currentDrawBounds.minX, x);
    currentDrawBounds.minY = Math.min(currentDrawBounds.minY, y);
    currentDrawBounds.maxX = Math.max(currentDrawBounds.maxX, x);
    currentDrawBounds.maxY = Math.max(currentDrawBounds.maxY, y);
  }
}

function onAnnotation(shape) {
  if (pointerOverlay.width !== localVideo.clientWidth || pointerOverlay.height !== localVideo.clientHeight) {
    syncOverlaySize();
  }

  if (shape.tool === "pointer") {
    drawFadingPointer(shape.x, shape.y);
  } else if (shape.tool === "draw") {
    if (shape.phase === "start") {
      currentDrawBounds = null;
      expandDrawBounds(shape.x, shape.y);
      overlayCtx.strokeStyle = "rgba(255, 106, 0, 0.9)"; // bright orange — draw tool
      overlayCtx.lineWidth = 3;
      overlayCtx.lineCap = "round";
      overlayCtx.lineJoin = "round";
      overlayCtx.beginPath();
      overlayCtx.moveTo(shape.x * pointerOverlay.width, shape.y * pointerOverlay.height);
    } else if (shape.phase === "move") {
      expandDrawBounds(shape.x, shape.y);
      overlayCtx.lineTo(shape.x * pointerOverlay.width, shape.y * pointerOverlay.height);
      overlayCtx.stroke();
    } else if (shape.phase === "end") {
      // Fade this stroke out 5 seconds after it's finished — clear just its
      // own bounding box (with padding) so other markup isn't affected.
      if (currentDrawBounds) {
        const bounds = currentDrawBounds;
        const w = pointerOverlay.width;
        const h = pointerOverlay.height;
        const pad = 10;
        const clearX = bounds.minX * w - pad;
        const clearY = bounds.minY * h - pad;
        const clearW = (bounds.maxX - bounds.minX) * w + pad * 2;
        const clearH = (bounds.maxY - bounds.minY) * h + pad * 2;
        setTimeout(() => overlayCtx.clearRect(clearX, clearY, clearW, clearH), 5000);
      }
      currentDrawBounds = null;
    }
  } else if (shape.tool === "clear") {
    overlayCtx.clearRect(0, 0, pointerOverlay.width, pointerOverlay.height);
  }
}

function drawFadingPointer(x, y) {
  const px = x * pointerOverlay.width;
  const py = y * pointerOverlay.height;
  const radius = 14;

  overlayCtx.beginPath();
  overlayCtx.arc(px, py, radius, 0, Math.PI * 2);
  overlayCtx.fillStyle = "rgba(163, 230, 53, 0.9)"; // lime green — pointer tool
  overlayCtx.fill();

  // Only clear the small region the dot occupied — NOT the whole canvas —
  // so a persistent freehand drawing elsewhere on the canvas isn't wiped out.
  const pad = radius + 4;
  setTimeout(() => {
    overlayCtx.clearRect(px - pad, py - pad, pad * 2, pad * 2);
  }, 1500);
}

// --- WebSocket signaling --------------------------------------------------
function connectSignaling() {
  ws = new WebSocket(SIGNALING_URL);

  ws.onopen = () => {
    setStatus("waitingAgent");
    ws.send(JSON.stringify({ type: MessageType.JOIN, sessionId, role: "end-user" }));
  };

  ws.onmessage = async (event) => {
    const msg = JSON.parse(event.data);

    switch (msg.type) {
      case MessageType.ANSWER:
        await peer.handleAnswer(msg.payload);
        setStatus("agentConnected");
        break;
      case MessageType.ICE_CANDIDATE:
        await peer.handleRemoteIceCandidate(msg.payload);
        break;
      case MessageType.REQUEST_SCREEN_SHARE:
        showScreenShareRequest();
        break;
      case MessageType.SESSION_TAKEN_OVER:
        handleSessionTakenOver();
        break;
      case MessageType.AGENT_JOINED:
        reofferToAgent();
        break;
      case MessageType.ERROR:
        console.error("Signaling error:", msg.message);
        break;
    }
  };

  ws.onclose = () => setStatus("disconnected");
  ws.onerror = (err) => console.error("WebSocket error", err);
}

/**
 * Called when an agent (re)joins the session — e.g. their dashboard page
 * reloaded mid-call. If we're already streaming, our old peer connection is
 * now talking to a dead browser tab with no way to know it. Close it and
 * offer fresh against whichever agent connection is live now. No-op if we
 * haven't started publishing yet — there's nothing to re-offer.
 */
async function reofferToAgent() {
  if (!activeStream) return;

  if (peer) peer.close();
  peer = new EndUserPeer(sendSignal, onAnnotation);
  await peer.startPublishing(activeStream);
  setStatus("requestingConnection");
}

/**
 * Called when another device scans the handoff QR code and takes over this
 * session. Stops our camera/screen share, tears down our peer connection,
 * and shows a clear message so the customer isn't left staring at a frozen
 * or silently-still-recording screen.
 */
function handleSessionTakenOver() {
  if (activeStream) {
    activeStream.getTracks().forEach((track) => track.stop());
    activeStream = null;
  }
  if (peer) {
    peer.close();
    peer = null;
  }
  localVideo.srcObject = null;
  screenStatusBar.classList.remove("active");
  videoViewport.style.display = "flex";
  startCameraBtn.disabled = true;
  startScreenBtn.disabled = true;
  setStatus("sessionMovedElsewhere");
  if (ws) ws.close();
}

function sendSignal(msg) {
  ws.send(JSON.stringify({ ...msg, sessionId }));
}

function broadcastStatus() {
  sendSignal({
    type: MessageType.STATUS,
    payload: { cam: currentMode === "camera", screen: currentMode === "screen" }
  });
}

// Makes the screen-share request hard to miss: a pulsing banner (CSS handles
// the animation) plus a phone vibration where supported. Note: iOS Safari
// does not implement the Vibration API at all — this is a no-op there, not
// an error, so it degrades gracefully for iPhone users.
function showScreenShareRequest() {
  screenShareBanner.style.display = "block";
  if (navigator.vibrate) {
    navigator.vibrate([200, 100, 200]);
  }
  setTimeout(() => (screenShareBanner.style.display = "none"), 8000);
}

// --- Media start/switch handlers ------------------------------------------
async function startWithStream(stream, mode) {
  const previousStream = activeStream;
  localVideo.srcObject = stream;
  currentMode = mode;
  activeStream = stream;
  screenPaused = false;

  // Camera mode: show the normal self-preview (useful — confirms the camera
  // is actually pointed at the right thing). Screen mode: hide the preview
  // in favor of a small status bar — showing customers a live view of their
  // own shared screen creates a confusing infinite-mirror effect.
  if (mode === "screen") {
    videoViewport.style.display = "none";
    screenStatusBar.classList.add("active");
    screenStatusText.textContent = t("screenSharingText");
  } else {
    videoViewport.style.display = "flex";
    screenStatusBar.classList.remove("active");
  }

  if (!hasStartedPublishing) {
    peer = new EndUserPeer(sendSignal, onAnnotation);
    await peer.startPublishing(stream);
    hasStartedPublishing = true;
    setStatus("requestingConnection");
  } else {
    await peer.switchTrack(stream);
    setStatus(mode === "camera" ? "switchedCamera" : "switchedScreen");
    // Stop the old stream's tracks now that we've switched off it — otherwise
    // e.g. the camera keeps silently running in the background after
    // switching to screen share.
    if (previousStream) {
      previousStream.getTracks().forEach((track) => track.stop());
    }
  }

  startCameraBtn.disabled = false;
  startScreenBtn.disabled = false;
  broadcastStatus();
}

startCameraBtn.addEventListener("click", async () => {
  permissionPriming.textContent = t("cameraPriming");
  permissionPriming.style.display = "block";
  try {
    const stream = await getBackCameraStream();
    permissionPriming.style.display = "none";
    await startWithStream(stream, "camera");
  } catch (err) {
    permissionPriming.style.display = "none";
    setStatus("cameraDeniedHelp");
    console.error(err);
  }
});

startScreenBtn.addEventListener("click", async () => {
  permissionPriming.textContent = t("screenPriming");
  permissionPriming.style.display = "block";
  try {
    const stream = await getScreenShareStream();
    permissionPriming.style.display = "none";
    screenShareBanner.style.display = "none";
    await startWithStream(stream, "screen");
  } catch (err) {
    permissionPriming.style.display = "none";
    setStatus("screenCancelled");
    console.error(err);
  }
});

pauseScreenBtn.addEventListener("click", () => {
  if (!activeStream || currentMode !== "screen") return;
  screenPaused = !screenPaused;
  activeStream.getVideoTracks().forEach((track) => (track.enabled = !screenPaused));
  pauseScreenBtn.textContent = screenPaused ? t("resumeBtn") : t("pauseBtn");
  screenStatusText.textContent = screenPaused ? t("screenPausedText") : t("screenSharingText");
});

stopScreenBtn.addEventListener("click", () => {
  if (!activeStream || currentMode !== "screen") return;
  activeStream.getTracks().forEach((track) => track.stop());
  activeStream = null;
  currentMode = null;
  screenPaused = false;
  screenStatusBar.classList.remove("active");
  videoViewport.style.display = "flex";
  localVideo.srcObject = null;
  broadcastStatus();
});

connectSignaling();
