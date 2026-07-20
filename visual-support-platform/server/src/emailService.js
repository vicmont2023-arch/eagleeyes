// Sends invite emails via Resend's REST API directly (no SDK dependency
// needed — Node 18+ has fetch built in, and this is a single simple call).
//
// Reads RESEND_API_KEY from process.env — set it in server/.env (gitignored,
// never commit it) and start the server with:
//   npm run dev   (already wired to load .env if present — see package.json)

const RESEND_API_URL = "https://api.resend.com/emails";

export async function sendInviteEmail({ to, customerName, sessionLink }) {
  const apiKey = process.env.RESEND_API_KEY;
  const fromAddress = process.env.RESEND_FROM_ADDRESS || "onboarding@resend.dev";

  if (!apiKey) {
    return { ok: false, error: "RESEND_API_KEY is not set. Add it to server/.env and restart the server." };
  }

  const subject = "Your eagleEye support session";
  const html = `
    <div style="font-family: sans-serif; max-width: 480px; margin: 0 auto;">
      <h2 style="color: #d9a33e;">eagleEye Support</h2>
      <p>Hi ${escapeHtml(customerName || "there")},</p>
      <p>Your support agent has started a session and is ready to help. Tap the button below to join:</p>
      <p style="text-align: center; margin: 2rem 0;">
        <a href="${sessionLink}" style="background:#d9a33e; color:#020617; padding:0.75rem 1.5rem; border-radius:0.5rem; text-decoration:none; font-weight:600;">
          Join Support Session
        </a>
      </p>
      <p style="color:#64748b; font-size:0.8rem;">If the button doesn't work, copy this link into your browser:<br>${sessionLink}</p>
    </div>
  `;

  try {
    const response = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: fromAddress,
        to: [to],
        subject,
        html
      })
    });

    const data = await response.json();

    if (!response.ok) {
      return { ok: false, error: data.message || "Resend API returned an error." };
    }

    return { ok: true, id: data.id };
  } catch (err) {
    return { ok: false, error: err.message };
  }
}

// Minimal HTML-escaping for the customer name, since it's interpolated into
// the email body — avoids a stray "<" or "&" breaking the rendered email.
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
