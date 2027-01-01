import { getRedisClient, isRedisReady } from "./redisClient.js";

const BREVO_ENDPOINT = "https://api.brevo.com/v3/smtp/email";
const fallbackDailySent = new Set();

function getFrontendUrl() {
  return (process.env.FRONTEND_URL || process.env.CORS_ORIGIN || "http://localhost:3000")
    .split(",")[0]
    .trim()
    .replace(/\/$/, "");
}

function escapeHtml(text = "") {
  return String(text)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getSecondsUntilEndOfDay() {
  const now = new Date();
  const end = new Date(now);
  end.setUTCHours(23, 59, 59, 999);
  const diff = Math.ceil((end.getTime() - now.getTime()) / 1000);
  return diff > 60 ? diff : 86400;
}

/**
 * Sends a transactional email via Brevo v3 SMTP API.
 * Fails open: logs errors without throwing so API requests remain unaffected.
 */
export async function sendBrevoEmail({ toEmail, toName, subject, htmlContent, textContent }) {
  const apiKey = process.env.BREVO_API_KEY;
  if (!apiKey || !toEmail) {
    return false;
  }

  const senderEmail = process.env.BREVO_SENDER_EMAIL || "noreply@connecteach.com";
  const senderName = process.env.BREVO_SENDER_NAME || "ConnectEach";

  try {
    const response = await fetch(BREVO_ENDPOINT, {
      method: "POST",
      headers: {
        accept: "application/json",
        "content-type": "application/json",
        "api-key": apiKey,
      },
      body: JSON.stringify({
        sender: { name: senderName, email: senderEmail },
        to: [{ email: toEmail, name: toName || toEmail }],
        subject,
        htmlContent,
        textContent,
      }),
    });

    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      console.error(`[Email] Brevo API error (${response.status}) for ${toEmail}:`, errBody);
      return false;
    }

    console.log(`[Email] Sent "${subject}" to ${toEmail}`);
    return true;
  } catch (err) {
    console.error(`[Email] Failed to send "${subject}" to ${toEmail}:`, err?.message || err);
    return false;
  }
}

/**
 * 1. Sends a professional email when a user receives a new connection request.
 */
export async function sendConnectionRequestEmail({ recipient, sender }) {
  if (!recipient?.email || !sender?.name) {
    return false;
  }

  const appUrl = getFrontendUrl();
  const connectionsUrl = `${appUrl}/myConnections`;
  const safeRecipient = escapeHtml(recipient.name || "there");
  const safeSenderName = escapeHtml(sender.name);
  const safeSenderUsername = escapeHtml(sender.username || "");

  const subject = `${sender.name} wants to connect with you on ConnectEach`;

  const htmlContent = `
    <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; border: 1px solid #e2e8f0; border-radius: 12px;">
      <h2 style="margin: 0 0 12px; color: #2563eb;">New Connection Request on ConnectEach</h2>
      <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">
        Hi ${safeRecipient},
      </p>
      <p style="font-size: 15px; line-height: 1.6; margin: 0 0 20px;">
        <strong>${safeSenderName}</strong> (@${safeSenderUsername}) would like to connect with you on <strong>ConnectEach</strong> to collaborate and grow your professional network.
      </p>
      <a href="${connectionsUrl}" style="display: inline-block; padding: 12px 22px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px;">
        View Connection Request
      </a>
      <p style="font-size: 12px; color: #64748b; margin-top: 24px;">
        You received this email because you have a registered account on ConnectEach.
      </p>
    </div>
  `;

  const textContent = `Hi ${recipient.name || "there"},\n\n${sender.name} (@${sender.username || ""}) sent you a connection request on ConnectEach.\n\nReview and respond here: ${connectionsUrl}\n\n— ConnectEach`;

  return sendBrevoEmail({
    toEmail: recipient.email,
    toName: recipient.name,
    subject,
    htmlContent,
    textContent,
  });
}

/**
 * Checks atomically (via Redis SET NX EX) whether this is the first team chat message of the day.
 */
async function claimFirstDailyTeamEmail(teamId) {
  const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD (UTC)
  const key = `email:team_daily:${String(teamId)}:${today}`;

  if (isRedisReady()) {
    try {
      const ttl = getSecondsUntilEndOfDay();
      const res = await getRedisClient().set(key, "1", { NX: true, EX: ttl });
      return res === "OK";
    } catch (err) {
      console.error("[Email] Redis daily check error:", err?.message || err);
    }
  }

  if (fallbackDailySent.has(key)) {
    return false;
  }
  fallbackDailySent.add(key);
  return true;
}

/**
 * 2. Sends an email to team members when a team receives its first chat message of the day.
 */
export async function sendDailyTeamMessageEmailIfFirst({ team, sender, messageBody }) {
  if (!team?._id || !sender?._id) {
    return false;
  }

  const isFirstToday = await claimFirstDailyTeamEmail(team._id);
  if (!isFirstToday) {
    return false;
  }

  const appUrl = getFrontendUrl();
  const teamUrl = `${appUrl}/team/${team._id}`;
  const teamName = team.teamName || "Your Team";
  const safeTeamName = escapeHtml(teamName);
  const safeSenderName = escapeHtml(sender.name || "A teammate");
  const preview = String(messageBody || "").trim().slice(0, 160);
  const safePreview = escapeHtml(preview);

  // Collect unique recipients (creator + members), excluding the sender
  const recipientMap = new Map();
  const candidates = [team.createdBy, ...(Array.isArray(team.members) ? team.members : [])];
  for (const person of candidates) {
    if (!person || !person._id || !person.email) continue;
    if (String(person._id) === String(sender._id)) continue;
    recipientMap.set(String(person._id), person);
  }

  if (recipientMap.size === 0) {
    return false;
  }

  const subject = `New message from ${teamName} team on ConnectEach`;

  await Promise.all(
    Array.from(recipientMap.values()).map((recipient) => {
      const safeRecipient = escapeHtml(recipient.name || "there");
      const htmlContent = `
        <div style="font-family: Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #1e293b; border: 1px solid #e2e8f0; border-radius: 12px;">
          <h2 style="margin: 0 0 12px; color: #2563eb;">New Activity in ${safeTeamName}</h2>
          <p style="font-size: 15px; line-height: 1.6; margin: 0 0 12px;">
            Hi ${safeRecipient},
          </p>
          <p style="font-size: 15px; line-height: 1.6; margin: 0 0 16px;">
            You got a new message from the <strong>${safeTeamName}</strong> team. <strong>${safeSenderName}</strong> started today's conversation:
          </p>
          ${safePreview ? `<blockquote style="margin: 0 0 20px; padding: 12px 16px; background: #f8fafc; border-left: 4px solid #2563eb; border-radius: 6px; font-size: 14px; color: #334155;">"${safePreview}"</blockquote>` : ""}
          <a href="${teamUrl}" style="display: inline-block; padding: 12px 22px; background-color: #2563eb; color: #ffffff; text-decoration: none; border-radius: 8px; font-weight: 600; font-size: 14px;">
            Open Team Chat
          </a>
          <p style="font-size: 12px; color: #64748b; margin-top: 24px;">
            You receive at most one daily notification email per team when the first message arrives.
          </p>
        </div>
      `;

      const textContent = `Hi ${recipient.name || "there"},\n\nYou got a new message from the ${teamName} team.\n${sender.name || "A teammate"}: "${preview}"\n\nOpen team chat: ${teamUrl}\n\n— ConnectEach`;

      return sendBrevoEmail({
        toEmail: recipient.email,
        toName: recipient.name,
        subject,
        htmlContent,
        textContent,
      });
    })
  );

  return true;
}
