// In-memory session store.
//
// IMPORTANT (for future-you): this only works for a single server process.
// When we move to multiple instances behind a load balancer, this file is
// the ONLY thing that needs to be replaced with a Redis-backed version —
// the shape of the API (createSession/getSession/removeSession) should stay
// the same so callers in hub.js don't need to change.

const sessions = new Map();

/**
 * A session represents one support call: one end-user + up to a few agents.
 * @typedef {Object} Session
 * @property {string} id
 * @property {WebSocket|null} endUserSocket
 * @property {Map<string, WebSocket>} agentSockets  // keyed by a generated connection id
 * @property {number} createdAt
 */

export function createSession(sessionId) {
  const session = {
    id: sessionId,
    endUserSocket: null,
    agentSockets: new Map(),
    createdAt: Date.now()
  };
  sessions.set(sessionId, session);
  return session;
}

export function getOrCreateSession(sessionId) {
  return sessions.get(sessionId) || createSession(sessionId);
}

export function getSession(sessionId) {
  return sessions.get(sessionId) || null;
}

export function removeSession(sessionId) {
  sessions.delete(sessionId);
}

/** Removes a socket from whichever session/role it belongs to. Called on disconnect. */
export function detachSocket(sessionId, connectionId) {
  const session = sessions.get(sessionId);
  if (!session) return;

  if (session.endUserSocket && session.endUserSocket.connectionId === connectionId) {
    session.endUserSocket = null;
  }
  session.agentSockets.delete(connectionId);

  // Clean up empty sessions so we don't leak memory over a long-running process.
  if (!session.endUserSocket && session.agentSockets.size === 0) {
    removeSession(sessionId);
  }
}
