# Architecture Notes

## Current shape (Stage 1)

```
End-User Browser  <--WebSocket-->  Signaling Server (Node/ws)  <--WebSocket-->  Agent Browser
        |                                                                            |
        └──────────────────────── RTCPeerConnection (direct P2P media) ─────────────┘
```

The signaling server **only** relays small JSON messages (offer/answer/ICE
candidates). Once the peer connection is established, video/audio flows
**directly between browsers** (or via TURN relay if direct connection is
blocked) — the signaling server never touches media data. This is why it's
cheap to run: it's just message-passing, not video processing.

## Known migration points (marked in code comments)

| File | What it is now | What it becomes later |
|---|---|---|
| `server/src/sessionStore.js` | In-memory `Map` | Redis-backed store (needed once we run >1 server instance) |
| `hub.js` `handleJoin()` | Accepts any sessionId | Verifies signed JWT before allowing join |
| `clients/*/webrtcPeer.js` `ICE_SERVERS` | Public STUN only | Add TURN (Open Relay free tier → later, self-hosted Coturn) |
| Both clients | Raw `RTCPeerConnection` | Optionally replaced by LiveKit SDK if/when we adopt an SFU |

## Why no SFU yet

An SFU (LiveKit/mediasoup) matters when you have many-to-many media fan-out
or need server-side recording/mixing. Right now each session is 1 end-user
+ 1 agent — a direct peer connection handles this fine and is simpler to
reason about. We'll revisit this in Stage 5 once concurrent session volume
or the QR-handoff/multi-agent-viewing feature makes a plain mesh
impractical.

## Why no Firebase

Firestore/Realtime DB bill per read/write/connection — a poor fit for
WebRTC signaling's high-frequency small-message pattern. A plain WebSocket
server (this repo) handles the same signaling role with cost that scales
with compute you provision, not per-message. Firebase Auth is still fine to
use for agent login if that's already in place — it's not the cost driver.

## TURN credential — current state and why it matters

`clients/agent-dashboard/webrtcPeer.js` and `clients/end-user/webrtcPeer.js`
both currently contain a **static, long-lived Metered.ca TURN credential**,
hardcoded and identical on both sides. This is fine for local/private
testing — it's what got real NAT traversal working in the first place.

It is **not safe to ship as-is**. Anyone who views page source on a
deployed version of this app can copy the credential and use your
Metered.ca bandwidth quota. Before any public link goes out:
1. Rotate the current credential in the Metered.ca dashboard.
2. Move to short-lived, per-session HMAC-generated TURN credentials (the
   Coturn `use-auth-secret` pattern described earlier in this project,
   which Metered.ca also supports via their API) — minted by the signaling
   server per session, not baked into client code.

## Data channel usage

The end-user (offerer) creates the `"annotations"` RTCDataChannel as part
of the initial offer. The agent (answerer) receives it via `pc.ondatachannel`.
Once established, either side can send/receive on the same channel object —
this is how agent pointer-clicks reach the end-user's screen in real time.
