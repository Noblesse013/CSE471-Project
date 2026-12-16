// Minimal Telegram Bot API client (#86). The bot token stays on the server; callers only pass a
// chat id and text. Sends never throw: a Telegram failure must not break a pickup update (#87).
const API_BASE = "https://api.telegram.org";
const TIMEOUT_MS = 10000;
const MAX_MESSAGE = 4096;

function botToken() {
  return (process.env.TELEGRAM_BOT_TOKEN || "").trim();
}

function isConfigured() {
  return Boolean(botToken());
}

// Calls one Bot API method. Returns { ok, result } or { ok: false, error }. Never throws.
async function callTelegram(method, payload) {
  const token = botToken();
  if (!token) return { ok: false, error: "TELEGRAM_NOT_SET_UP" };
  try {
    const response = await fetch(`${API_BASE}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT_MS)
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || !data.ok) {
      return { ok: false, error: (data && data.description) || `Telegram answered ${response.status}.` };
    }
    return { ok: true, result: data.result };
  } catch (error) {
    return { ok: false, error: error.message || "Could not reach Telegram." };
  }
}

// Sends a plain-text message. Returns the same shape as callTelegram and never throws.
function sendMessage(chatId, text) {
  if (!chatId) return Promise.resolve({ ok: false, error: "Missing chat id." });
  return callTelegram("sendMessage", { chat_id: chatId, text: String(text).slice(0, MAX_MESSAGE) });
}

module.exports = { isConfigured, sendMessage, callTelegram };
