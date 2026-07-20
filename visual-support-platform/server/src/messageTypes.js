// Shared message type constants for the signaling protocol.
// Keeping these centralized avoids typo bugs like "offer" vs "Offer" across files.

export const MessageType = {
  JOIN: "join",             // client -> server: "I am joining session X as role Y"
  OFFER: "offer",           // end-user -> server -> agent
  ANSWER: "answer",         // agent -> server -> end-user
  ICE_CANDIDATE: "ice-candidate", // either direction
  LEAVE: "leave",           // either side hangs up
  ERROR: "error",           // server -> client
  STATUS: "status",         // end-user -> agent: { cam, screen } booleans, for the dashboard indicator dots
  REQUEST_SCREEN_SHARE: "request-screen-share", // agent -> end-user: "please switch to screen share"
  SESSION_TAKEN_OVER: "session-taken-over", // server -> old end-user device: "a new device just took over this session"
  AGENT_JOINED: "agent-joined" // server -> end-user: "an agent just (re)connected — re-offer if you're already streaming"
  // Note: annotation shapes (pointer/draw/clear) travel over the WebRTC data
  // channel directly, peer-to-peer — they never touch this signaling server.
};

export const Role = {
  END_USER: "end-user",
  AGENT: "agent"
};
