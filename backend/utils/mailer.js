// Sends email over SMTP with Nodemailer (#140). The settings live in backend/.env only:
//   SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS, MAIL_FROM
// Any SMTP account works, e.g. Gmail with an app password (smtp.gmail.com, port 465).
// Sends never throw: like Telegram, an email failure must not undo the action that triggered it.
//
//   const mailer = require("../utils/mailer");
//   const { ok, error } = await mailer.sendMail({ to, subject, text, html });
const nodemailer = require("nodemailer");

const TIMEOUT_MS = 10000;

// Tests swap in a stub with useTransport(), so no test ever reaches a real inbox. Under
// `node --test` (which sets NODE_TEST_CONTEXT) the real SMTP settings are never used, even if
// backend/.env has them: without a stub, email counts as not set up.
let testTransport = null;
const runningTests = () => Boolean(process.env.NODE_TEST_CONTEXT);
let transport = null;
let transportKey = "";

const setting = (name) => (process.env[name] || "").trim();

function settings() {
  const port = Number(setting("SMTP_PORT")) || 587;
  return {
    host: setting("SMTP_HOST"),
    port,
    user: setting("SMTP_USER"),
    pass: setting("SMTP_PASS"),
    from: setting("MAIL_FROM") || setting("SMTP_USER")
  };
}

// Email is set up when there is a server to send through and an address to send from.
function isConfigured() {
  if (testTransport) return true;
  if (runningTests()) return false;
  const { host, from } = settings();
  return Boolean(host && from);
}

// One transport, made again only if the settings change.
function currentTransport() {
  if (testTransport) return testTransport;
  const { host, port, user, pass } = settings();
  const key = [host, port, user, pass].join("|");
  if (!transport || key !== transportKey) {
    transport = nodemailer.createTransport({
      host,
      port,
      // Port 465 speaks TLS from the start; other ports upgrade with STARTTLS.
      secure: port === 465,
      auth: user ? { user, pass } : undefined,
      connectionTimeout: TIMEOUT_MS,
      greetingTimeout: TIMEOUT_MS,
      socketTimeout: TIMEOUT_MS
    });
    transportKey = key;
  }
  return transport;
}

// Sends one email. Returns { ok: true } or { ok: false, error }. Never throws.
async function sendMail({ to, subject, text, html }) {
  if (!isConfigured()) return { ok: false, error: "MAIL_NOT_SET_UP" };
  if (!to) return { ok: false, error: "Missing recipient." };
  try {
    await currentTransport().sendMail({
      from: testTransport ? "test@example.com" : settings().from,
      to,
      subject,
      text,
      html
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: error.message || "Could not send the email." };
  }
}

// For tests: send through `stub` (an object with sendMail(message)) instead of SMTP. Pass null
// to remove it (under node --test, email is then not set up).
function useTransport(stub) {
  testTransport = stub;
}

module.exports = { isConfigured, sendMail, useTransport };
