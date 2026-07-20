// Wraps RTCPeerConnection for the end-user (publisher) side.
// This is the "manual signaling" version — see docs/ARCHITECTURE.md for
// how this gets swapped for the LiveKit SDK later at scale.
//
// SECURITY NOTE: see the matching comment in ../agent-dashboard/webrtcPeer.js —
// this is a long-lived static TURN credential, fine for private testing only.
const ICE_SERVERS = [
  { urls: "stun:stun.relay.metered.ca:80" },
  { urls: "turn:global.relay.metered.ca:80", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" },
  { urls: "turn:global.relay.metered.ca:80?transport=tcp", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" },
  { urls: "turn:global.relay.metered.ca:443", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" },
  { urls: "turns:global.relay.metered.ca:443?transport=tcp", username: "9798453ad87eae240cb9bbc0", credential: "2PjoTnF4ClyGcc6C" }
];

export class EndUserPeer {
  /**
   * @param sendSignal   function(msg) -> sends over the websocket
   * @param onAnnotation function(shape) -> called when the agent draws/points at something
   */
  constructor(sendSignal, onAnnotation) {
    this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.sendSignal = sendSignal;
    this.onAnnotation = onAnnotation;
    this.currentSender = null; // the RTCRtpSender whose video track we swap for camera/screen switching

    // We (the end-user/offerer) create this channel so it's included in the
    // initial offer's SDP. The agent side receives it via pc.ondatachannel —
    // once established, either side can send/receive on it.
    this.annotationChannel = this.pc.createDataChannel("annotations", { ordered: true });
    this.annotationChannel.onmessage = (event) => {
      const shape = JSON.parse(event.data);
      if (this.onAnnotation) this.onAnnotation(shape);
    };

    // No mic/audio feature — see docs/ROADMAP.md. This connection is visual-only.
    this.pc.onicecandidate = (event) => {
      if (event.candidate) {
        this.sendSignal({ type: "ice-candidate", payload: event.candidate });
      }
    };

    this.pc.onconnectionstatechange = () => {
      console.log("[peer] connection state:", this.pc.connectionState);
    };
  }

  /** Starts publishing for the first time (creates the offer). */
  async startPublishing(videoStream) {
    const videoTrack = videoStream.getVideoTracks()[0];
    this.currentSender = this.pc.addTrack(videoTrack, videoStream);

    const offer = await this.pc.createOffer();
    await this.pc.setLocalDescription(offer);
    this.sendSignal({ type: "offer", payload: offer });
  }

  /** Swaps the outgoing video track without renegotiating (camera <-> screen share). */
  async switchTrack(newStream) {
    const newTrack = newStream.getVideoTracks()[0];
    if (this.currentSender) {
      await this.currentSender.replaceTrack(newTrack);
    }
  }

  async handleAnswer(answer) {
    await this.pc.setRemoteDescription(answer);
  }

  async handleRemoteIceCandidate(candidate) {
    try {
      await this.pc.addIceCandidate(candidate);
    } catch (err) {
      console.error("Error adding remote ICE candidate", err);
    }
  }

  close() {
    this.pc.close();
  }
}
