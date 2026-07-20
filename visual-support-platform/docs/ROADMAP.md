# Roadmap

Tracking what's built, what's next, and the reasoning for the order —
so we don't relitigate priorities every session.

## ✅ Stage 1 — Core mechanic (DONE)
- [x] WebSocket signaling server (offer/answer/ICE relay)
- [x] End-user camera capture + back-camera constraint w/ fallback
- [x] End-user screen share capture
- [x] Camera ↔ screen share switching mid-call (`replaceTrack`)
- [x] Agent dashboard live video viewer
- [x] Annotation data channel (agent click → pointer shown on end-user's screen)
- [x] Snapshot capture (currently downloads locally)

## ✅ Stage 1 — Core mechanic (DONE)
- [x] WebSocket signaling server (offer/answer/ICE relay)
- [x] End-user camera capture + back-camera constraint w/ fallback
- [x] End-user screen share capture
- [x] Camera ↔ screen share switching mid-call (`replaceTrack`)
- [x] Agent dashboard live video viewer
- [x] Annotation data channel (agent click → pointer shown on end-user's screen)
- [x] Snapshot capture (currently downloads locally)

## ✅ Stage 2 — Make it usable outside localhost (IN PROGRESS)
- [x] TURN server configured (Metered.ca), symmetric on both agent + end-user
- [x] "Request screen share" — agent can prompt the customer to switch, with a
      pulsing banner + phone vibration (vibration is a no-op on iOS Safari,
      which doesn't implement the Vibration API — degrades gracefully there)
- [x] Live status indicators (Cam/Screen dots) driven by real customer state
- [x] eagleEye visual design adopted as the real UI (zero-dependency CSS — no CDN to break)
- [x] Upgraded annotation tool: Pointer (quick fading tap) + Draw (persistent
      freehand — arrows, circles, scribbles, whatever the agent draws by hand),
      plus a Clear Markup button. Travels over the WebRTC data channel directly,
      not through the signaling server.
- [x] English + Spanish support on the customer-facing page (`t(key)` pattern —
      adding a third language later is just adding another dictionary, no other
      code changes needed)
- [x] Removed the mic/two-way-audio feature — the assumed workflow is the agent
      is already on a phone call with the customer, so browser mic permission
      prompts were pure friction with no benefit. (If a future workflow needs
      web-only customers with no phone contact, this would need to come back
      as a fallback — noted here so it isn't forgotten.)
- [x] QR handoff — agent can show a QR code for the current session; scanning
      it on a new device (tablet, laptop, another phone) joins the same
      session and the old device is automatically told to stop and stand down
      (camera/mic stopped, connection closed, clear message shown). Uses a
      locally-bundled QR generator (`clients/agent-dashboard/vendor/qrcode.js`,
      MIT licensed, no external CDN call).
- [x] Fixed real bug: if the agent's page reloaded mid-session, the customer's
      existing connection had no way to know and kept talking to a dead
      connection — video would never reappear. Server now notifies the
      end-user whenever an agent (re)joins, and the end-user re-offers if
      it's already streaming.
- [x] Fixed a layout stability issue on the agent dashboard — the video box
      had a fixed pixel height with a fluid width, so its proportions shifted
      as the window resized. Now locked to a 16:9 aspect ratio.
- [x] Annotation tools now have distinct colors: lime green for Pointer,
      bright orange for Draw — consistent on both the agent's and customer's
      screens.
- [x] "Request Screen Share" button now pulses (pending state) after being
      clicked, clearing automatically once the customer actually switches
- [x] Handoff QR is now gated behind a consent/permissions acknowledgment —
      the agent must click through a brief notice before the QR code is
      revealed
- [x] Email invite delivery is now real — wired to Resend's API
      (`server/src/emailService.js`, `POST /api/send-invite`). Requires a
      `RESEND_API_KEY` in `server/.env` (gitignored, not included in this repo).
      SMS still falls back to copy-to-clipboard until Twilio is wired up the
      same way.
- [ ] Deploy signaling server to a free/cheap host (Fly.io or Railway free tier)
- [ ] Session-link generation is currently a plain copy-to-clipboard URL — actual SMS/email
      delivery (Twilio/Resend) still needs a backend endpoint
- [ ] **Security TODO before any public deployment**: rotate the Metered.ca TURN credential
      currently hardcoded in client JS, and move to short-lived HMAC-generated credentials
      (see docs/ARCHITECTURE.md)

## 🔜 Stage 3 — Security & session lifecycle
- [ ] Signed, single-use, short-lived JWT session links
- [ ] Session expiry enforcement (10 min)
- [ ] Replace in-memory sessionStore.js with Redis (also unlocks multi-instance scaling)

## 🔜 Stage 4 — Differentiator features
- [ ] QR code session handoff (wife's phone → husband's phone, same ticket)
- [ ] Polished agent dashboard UI (React), multiple concurrent sessions view
- [ ] Recording on-demand (only when agent explicitly requests)

## 🔜 Stage 5 — Scale infrastructure
- [ ] Move off free-tier hosting once real usage starts
- [ ] Self-hosted Coturn (own TURN, not just free public relay)
- [ ] Evaluate LiveKit (self-hosted OSS) if concurrent session count justifies it
- [ ] Redis Pub/Sub cross-node signaling if running multiple server instances

## 🌟 Stage 6 — AI-assisted support (the differentiator vs. TechSee)
Deliberately last — depends on everything above being stable, and is the
most technically ambitious piece (live speech-to-text + LLM step generation
pushed into the agent UI in real time).
- [ ] Audio capture + streaming transcription (e.g., Deepgram/AssemblyAI)
- [ ] LLM step-extraction from live transcript
- [ ] Real-time step list UI in agent dashboard
- [ ] "Send steps to customer" via email/SMS

---

**Rule of thumb going forward:** nothing moves to the next stage until the
current stage has been manually tested end-to-end (real phone, real
network, not just two localhost tabs).
