import { createServer } from "http";
import { WebSocketServer } from "ws";
import { registerConnection } from "./hub.js";
import { sendInviteEmail } from "./emailService.js";

const PORT = process.env.PORT || 8080;

// CORS is needed because the agent dashboard (localhost:5501) and this
// signaling server (localhost:8080) run on different ports — the browser
// treats that as a different origin. In production, tighten this to your
// actual agent-dashboard domain instead of "*".
function setCorsHeaders(res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch (err) {
        reject(err);
      }
    });
    req.on("error", reject);
  });
}

const httpServer = createServer(async (req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ status: "ok" }));
    return;
  }

  if (req.url === "/api/send-invite") {
    setCorsHeaders(res);

    if (req.method === "OPTIONS") {
      // CORS preflight — browser sends this before the real POST.
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.method !== "POST") {
      res.writeHead(405, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Method not allowed" }));
      return;
    }

    try {
      const { channel, to, customerName, sessionLink } = await readJsonBody(req);

      if (!to || !sessionLink) {
        res.writeHead(400, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: "Missing 'to' or 'sessionLink'" }));
        return;
      }

      if (channel === "email") {
        const result = await sendInviteEmail({ to, customerName, sessionLink });
        res.writeHead(result.ok ? 200 : 502, { "Content-Type": "application/json" });
        res.end(JSON.stringify(result));
        return;
      }

      // SMS not wired up yet — see docs/ROADMAP.md Stage 2.
      res.writeHead(501, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "SMS delivery isn't configured yet." }));
    } catch (err) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ ok: false, error: "Malformed request body" }));
    }
    return;
  }

  res.writeHead(404);
  res.end();
});

const wss = new WebSocketServer({ server: httpServer, path: "/ws" });

wss.on("connection", (ws) => {
  registerConnection(ws);
});

httpServer.listen(PORT, () => {
  console.log(`Signaling server listening on http://localhost:${PORT}`);
  console.log(`WebSocket endpoint: ws://localhost:${PORT}/ws`);
  if (!process.env.RESEND_API_KEY) {
    console.log(`Note: RESEND_API_KEY not set — email invites will fail until it's added to server/.env`);
  }
});
