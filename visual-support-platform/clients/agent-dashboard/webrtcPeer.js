// Wraps RTCPeerConnection for the agent (subscriber) side.
// This is the "manual signaling" version — see docs/ARCHITECTURE.md for
// how this gets swapped for the LiveKit SDK later at scale.
//
// SECURITY NOTE: the TURN credential below is a long-lived static secret.
// That's fine for local/private testing, but if this code is ever deployed
// somewhere reachable by the public, anyone can view-source this file and
// use your Metered.ca quota. Rotate the credential and move to short-lived
// HMAC-generated TURN credentials (see docs/ARCHITECTURE.md) before that happens.
const ICE_SERVERS = [
  { urls: "stun:stun.relay.metered.ca:80" },
  { urls: "turn:global.relay.metered.ca:80", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" },
  { urls: "turn:global.relay.metered.ca:80?transport=tcp", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" },
  { urls: "turn:global.relay.metered.ca:443", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" },
  { urls: "turns:global.relay.metered.ca:443?transport=tcp", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" }
];

export class AgentPeer {
  /**
   * @param sendSignal   function(msg) -> sends over the websocket
   * @param onRemoteVideo function(stream) -> called when the customer's camera/screen track arrives
   */
  constructor(sendSignal, onRemoteVideo) {
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.sendSignal = sendSignal;
    this.annotationChannel = null; // set once the end-user's data channel arrives
    this.pendingAnnotations = []; // shapes sent before the channel finished opening — flushed once it does

    // No mic/audio feature — see docs/ROADMAP.md. Agents are assumed to be on
    // a phone call with the customer already; this connection is visual-only.
    this.pc.ontrack = (event) => {
      if (event.track.kind === "video") {
        onRemoteVideo(event.streams[0]);
      }
    };

    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendSignal({ type: "ice-candidate", payload: event.candidate });
      }
    };

    // The end-user (offerer) created the data channel; we receive it here.
    // It may not be "open" yet the instant this fires — wait for its own
    // onopen before assuming sendAnnotation() will actually deliver.
    this.pc.ondatachannel = (event) => {
      this.annotationChannel = event.channel;
      this.annotationChannel.onopen = () => this.flushPendingAnnotations();
    };

    this.pc.onconnectionstatechange = () => {
      console.log("[peer] connection state:", this.pc.connectionState);
    };
  }

  async handleOffer(offer) {
    await this.pc.setRemoteDescription(offer);
    const answer = await this.pc.createAnswer();
    await this.pc.setLocalDescription(answer);
    this.sendSignal({ type: "answer", payload: answer });
  }

  async handleRemoteIceCandidate(candidate) {
    try {
      await this.pc.addIceCandidate(candidate);
    } catch (err) {
      console.error("Error adding remote ICE candidate", err);
    }
  }

  /**
   * Sends a finalized annotation shape to the end-user for rendering.
   * `shape` is one of:
   *   { tool: "pointer", x, y }
   *   { tool: "circle", x, y, r }
   *   { tool: "arrow", x1, y1, x2, y2 }
   *   { tool: "freehand", points: [{x,y}, ...] }
   * All coordinates are normalized (0-1) so they map correctly regardless
   * of the customer's actual screen resolution.
   */
  sendAnnotation(shape) {
    if (this.annotationChannel && this.annotationChannel.readyState === "open") {
      this.annotationChannel.send(JSON.stringify(shape));
    } else {
      // Channel not ready yet (rare, brief window right after connecting) —
      // queue it rather than silently dropping it. Flushed once the channel opens.
      this.pendingAnnotations.push(shape);
    }
  }

  flushPendingAnnotations() {
    if (!this.annotationChannel || this.annotationChannel.readyState !== "open") return;
    for (const shape of this.pendingAnnotations) {
      this.annotationChannel.send(JSON.stringify(shape));
    }
    this.pendingAnnotations = [];
  }

  close() {
    this.pc.close();
  }
}
