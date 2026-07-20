# Visual Support Platform — MVP

Zero-download remote visual support: an end-user opens a link, shares their
camera or screen, and an agent watches live and can point at things on the
end-user's screen — all in the browser, no installs.

This is the **local/dev MVP** stage. See `docs/ROADMAP.md` for what comes
after this works, and `docs/ARCHITECTURE.md` for how each piece is meant to
evolve toward production scale.

## Project Structure

```
visual-support-platform/
├── server/                   # Node.js WebSocket signaling server
│   └── src/
│       ├── index.js          # entrypoint (HTTP + WS server)
│       ├── hub.js             # message routing logic (offer/answer/ICE relay)
│       ├── sessionStore.js    # in-memory session state (swap for Redis later)
│       └── messageTypes.js    # shared message type constants
│
├── clients/
│   ├── end-user/              # the customer's page — camera/screen share
│   └── agent-dashboard/       # the support agent's viewing page
│
└── docs/
    ├── ARCHITECTURE.md
    └── ROADMAP.md
```

## Running Locally

### 1. Start the signaling server

```bash
cd server
npm install
npm run dev
```

You should see:
```
Signaling server listening on http://localhost:8080
WebSocket endpoint: ws://localhost:8080/ws
```

### 2. Serve the client pages

These are plain static files — no build step yet. From the project root:

```bash
npx serve clients/end-user -p 5500
npx serve clients/agent-dashboard -p 5501
```

(Or use the VS Code "Live Server" extension, or Python's
`python3 -m http.server 5500`, if you don't want to install `serve`.)

### 3. Open both pages

- End-user: `http://localhost:5500`
- Agent: `http://localhost:5501`

Both default to the same test session ID (`test-session-123`), so they'll
find each other automatically. Click **"Use Back Camera"** or **"Share My
Screen"** on the end-user page, and the video should appear on the agent
dashboard within a second or two.

Click anywhere on the agent's video to drop a pointer marker — it should
appear as a red dot on the end-user's screen.

## Testing on a Real Phone (over cellular, not just wifi)

Your laptop's `localhost` isn't reachable from your phone. Use a free tunnel:

```bash
# Install once: https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/
cloudflared tunnel --url http://localhost:8080
```

This gives you a public `https://xxxx.trycloudflare.com` URL. Then open the
end-user page on your phone with the WebSocket URL pointed at that tunnel:

```
http://localhost:5500?wsUrl=wss://xxxx.trycloudflare.com/ws&session=test-session-123
```

(Note: `ws://` becomes `wss://` since the tunnel serves HTTPS.)

## What's Intentionally Missing Right Now

This is the "does the core mechanic work" stage. Not yet implemented
(on purpose — see `docs/ROADMAP.md` for why and when):

- Authentication / signed session links (JWT)
- TURN server (needed for strict corporate firewalls / some mobile carriers)
- Multi-instance scaling (Redis pub/sub)
- Sending snapshots via SMS/email
- QR code session handoff between devices
- AI-assisted live step generation

## Cost

Everything above runs for **$0** — local Node process, free STUN, free
Cloudflare Tunnel. No cloud services required until we're ready to deploy
somewhere other agents/testers can reach without your laptop running.
