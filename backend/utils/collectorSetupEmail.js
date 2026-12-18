// The email that carries a collector's one-time setup link (#140). It goes only to the address the
// coordinator entered for that collector, and the link itself is never stored or logged: only
// the hash of its token is kept (controllers/collectorController.js).
const mailer = require("./mailer");
const { frontendUrl } = require("./checkout");

const escapeHtml = (value) => String(value)
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;")
  .replace(/'/g, "&#39;");

// { subject, text, html } for one setup link.
//   collectorName: "Karim Ahmed", coordinatorName: "Hope Orphanage", link: the full https link,
//   days: how long it works, replacement: true when it replaces an earlier link.
function setupLinkEmail({ collectorName, coordinatorName, link, days, replacement = false }) {
  const who = coordinatorName || "Your coordinator";
  const intro = replacement
    ? `${who} made a new setup link for your Utshob collector account. Any earlier link no longer works.`
    : `${who} added you as a food collector on Utshob.`;
  const action = "Open the link below to choose your password and log in.";
  const validity = `The link works once and expires in ${days} days.`;
  const ignore = "If you weren't expecting this, you can ignore this email.";

  const text = [
    `Hello ${collectorName},`,
    "",
    intro,
    action,
    "",
    link,
    "",
    validity,
    "",
    ignore
  ].join("\n");

  const html = `<!DOCTYPE html>
<html><body style="margin:0;padding:24px;background:#f9fafb;font-family:Arial,Helvetica,sans-serif;color:#111827">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:8px;padding:24px">
    <p style="margin:0 0 12px">Hello ${escapeHtml(collectorName)},</p>
    <p style="margin:0 0 12px">${escapeHtml(intro)}</p>
    <p style="margin:0 0 20px">${escapeHtml(action)}</p>
    <p style="margin:0 0 20px">
      <a href="${escapeHtml(link)}" style="display:inline-block;background:#047857;color:#ffffff;text-decoration:none;font-weight:bold;padding:10px 18px;border-radius:6px">Set up my account</a>
    </p>
    <p style="margin:0 0 6px;font-size:13px;color:#4b5563">Or copy this link into your browser:</p>
    <p style="margin:0 0 20px;font-size:13px;word-break:break-all"><a href="${escapeHtml(link)}" style="color:#047857">${escapeHtml(link)}</a></p>
    <p style="margin:0 0 12px;font-size:13px;color:#4b5563">${escapeHtml(validity)}</p>
    <p style="margin:0;font-size:13px;color:#6b7280">${escapeHtml(ignore)}</p>
  </div>
</body></html>`;

  const subject = replacement ? "Your new Utshob setup link" : `${who} added you as a collector on Utshob`;
  return { subject, text, html };
}

// Emails the setup link to the collector's own address. Returns true when it went out. Never
// throws, so adding a collector or making a new link works even when email is down.
async function sendSetupLink({ collector, coordinatorName, setupPath, days, replacement = false }) {
  if (!collector || !collector.email || !mailer.isConfigured()) return false;
  const message = setupLinkEmail({
    collectorName: collector.name,
    coordinatorName,
    link: `${frontendUrl()}${setupPath}`,
    days,
    replacement
  });
  const result = await mailer.sendMail({ to: collector.email, ...message });
  // Log only why it failed: never the link, which carries the token.
  if (!result.ok) console.error("Couldn't email the collector setup link:", result.error);
  return result.ok;
}

module.exports = { setupLinkEmail, sendSetupLink };
