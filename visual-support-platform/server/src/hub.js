import { randomUUID } from "crypto";
import { MessageType, Role } from "./messageTypes.js";
import { getOrCreateSession, getSession, detachSocket } from "./sessionStore.js";

/**
 * Attaches all the message-handling logic to a raw WebSocket connection.
 * Kept separate from index.js so the transport (ws library, http server setup)
 * stays decoupled from the signaling logic itself.
 */
export function registerConnection(ws) {
  // Each physical socket gets its own id so we can find/remove it later
  // regardless of which session it belongs to.
  ws.connectionId = randomUUID();
  ws.sessionId = null;
  ws.role = null;

  ws.on("message", (raw) => {
    let msg;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return sendError(ws, "Malformed JSON message");
    }

    switch (msg.type) {
      case MessageType.JOIN:
        return handleJoin(ws, msg);
      case MessageType.OFFER:
        return relayToAgents(ws, msg);
      case MessageType.ANSWER:
        return relayToEndUser(ws, msg);
      case MessageType.ICE_CANDIDATE:
        return relayIceCandidate(ws, msg);
      case MessageType.STATUS:
        return relayToAgents(ws, msg); // end-user -> agent(s): "my cam/mic/screen state changed"
      case MessageType.REQUEST_SCREEN_SHARE:
        return relayToEndUser(ws, msg); // agent -> end-user: "please switch to screen share"
      case MessageType.LEAVE:
        return handleLeave(ws);
      default:
        return sendError(ws, `Unknown message type: ${msg.type}`);
    }
  });

  ws.on("close", () => {
    handleLeave(ws);
  });
}

function handleJoin(ws, msg) {
  const { sessionId, role } = msg;

  if (!sessionId || !role) {
    return sendError(ws, "join requires sessionId and role");
  }
  if (role !== Role.END_USER && role !== Role.AGENT) {
    return sendError(ws, `Invalid role: ${role}`);
  }

  // NOTE: this is where JWT verification will plug in later —
  // for now, any sessionId is accepted so we can test the mechanics first.
  const session = getOrCreateSession(sessionId);

  ws.sessionId = sessionId;
  ws.role = role;

  if (role === Role.END_USER) {
    // If a different device is already connected as the end-user for this
    // session, tell it a handoff just happened before we replace it. This is
    // what powers the QR handoff feature: the agent shows a QR code, a new
    // device scans it and joins, and the old device gets told to gracefully
    // stop (stop camera/mic, close its connection) instead of silently
    // continuing to stream in the background.
    const isDifferentDevice = session.endUserSocket && session.endUserSocket.connectionId !== ws.connectionId;
    if (isDifferentDevice) {
      session.endUserSocket.send(JSON.stringify({ type: MessageType.SESSION_TAKEN_OVER }));
    }
    session.endUserSocket = ws;
  } else {
    session.agentSockets.set(ws.connectionId, ws);

    // If the agent's page reloads or reconnects mid-session, the customer's
    // existing peer connection is now talking to a dead browser tab with no
    // way to know that happened. Tell the end-user an agent just joined so
    // it can re-offer against the new agent connection if it's already
    // streaming. Harmless no-op if the end-user hasn't started publishing yet.
    if (session.endUserSocket) {
      session.endUserSocket.send(JSON.stringify({ type: MessageType.AGENT_JOINED }));
    }
  }

  ws.send(JSON.stringify({ type: "joined", sessionId, role }));
  console.log(`[join] session=${sessionId} role=${role} connId=${ws.connectionId}`);
}

function relayToAgents(ws, msg) {
  const session = getSession(ws.sessionId);
  if (!session) return sendError(ws, "Not in a valid session");

  for (const agentSocket of session.agentSockets.values()) {
    agentSocket.send(JSON.stringify(msg));
  }
}

function relayToEndUser(ws, msg) {
  const session = getSession(ws.sessionId);
  if (!session || !session.endUserSocket) return sendError(ws, "No end-user in session");

  session.endUserSocket.send(JSON.stringify(msg));
}

function relayIceCandidate(ws, msg) {
  // ICE candidates can flow either direction, so relay to "the other side(s)".
  const session = getSession(ws.sessionId);
  if (!session) return sendError(ws, "Not in a valid session");

  if (ws.role === Role.END_USER) {
    for (const agentSocket of session.agentSockets.values()) {
      agentSocket.send(JSON.stringify(msg));
    }
  } else if (session.endUserSocket) {
    session.endUserSocket.send(JSON.stringify(msg));
  }
}

function handleLeave(ws) {
  if (!ws.sessionId) return;
  detachSocket(ws.sessionId, ws.connectionId);
  console.log(`[leave] session=${ws.sessionId} connId=${ws.connectionId}`);
}

function sendError(ws, message) {
  ws.send(JSON.stringify({ type: MessageType.ERROR, message }));
  console.warn(`[error] ${message}`);
}
