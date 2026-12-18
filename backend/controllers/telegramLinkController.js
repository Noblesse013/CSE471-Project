// Telegram linking (#86): one-time codes, the bot webhook, and the settings actions.
// The bot token and webhook secret stay in backend/.env; this controller never returns them.
const { timingSafeEqual } = require("node:crypto");
const User = require("../models/User");
const TelegramLinkCode = require("../models/TelegramLinkCode");
const { hasTelegramReminders } = require("../utils/telegramAccess");
const { isConfigured, sendMessage } = require("../utils/telegram");
const { helpText, setChatMenu, clearChatMenu, matchPlainWords, runCommand, isCommand } = require("../utils/telegramCommands");
const { ApiError } = require("../utils/apiResponse");

// Ushi, the bot's voice: warm, short and clear, with a little emoji. Every reply still says plainly
// what happened and what to do next, so it works for someone reading it in a hurry on the road.
const START_HELP = [
  "Hi, I'm Ushi 👋 Utshob's pickup helper.",
  "To connect us, open Settings → Telegram in Utshob and tap Link Telegram. I'll take it from there!"
].join("\n");
const INVALID_CODE = "Hmm, that link is invalid or has expired 🤔 Grab a fresh one from Settings → Telegram in Utshob and try again.";
const STOPPED = [
  "Okay, I'll stay quiet 🤫 Reminders are off.",
  "You'll still see everything under the bell in Utshob, or send /updates. Send /resume to turn me back on."
].join("\n");
const ALREADY_LINKED = "This Telegram is already linked to another Utshob account 🙂 Unlink it there first, then come back to me.";
const UNKNOWN_COMMAND = "Sorry, I didn't catch that 😅 Send /help to see what I can do.";
const NOT_LINKED = "I don't know this chat yet 🙂 It's not linked to Utshob. Open Settings → Telegram in Utshob and tap Link Telegram to connect us.";
const NOT_ACTIVE = "This Utshob account isn't active right now. An admin can help you with that 🙏";
const RESUMED = "Welcome back 🔔 Reminders are on again. I'll message you about your pickups.";
const ALREADY_ON = "Reminders are already on 🔔 Send /stop if you need a break.";
const RESUME_NEEDS_PLAN = "Telegram reminders need a paid plan for hosts. Once you upgrade, send /resume again 🙂";
const PRIVATE_ONLY = "I only chat one-to-one 🙂 Open a private chat with me to link your Utshob account.";
const HELP = [
  "Here's what I can do 🍱",
  "/status - see which account I'm linked to, and whether reminders are on",
  "/stop - pause reminders (everything stays under the bell in Utshob)",
  "/help - show this list",
  "",
  "To link me or turn reminders back on, open Settings → Telegram in Utshob."
].join("\n");
const ROLE_NAMES = { coordinator: "coordinator", collector: "collector", donor: "donor", host: "host", vendor: "vendor", admin: "admin" };

function botUsername() {
  return (process.env.TELEGRAM_BOT_USERNAME || "").trim().replace(/^@/, "");
}

function assertLinkConfigured() {
  if (!isConfigured() || !botUsername()) {
    throw new ApiError(
      503,
      "TELEGRAM_NOT_SET_UP",
      "Telegram is not set up yet. Add TELEGRAM_BOT_TOKEN and TELEGRAM_BOT_USERNAME to backend/.env."
    );
  }
}

function assertWebhookConfigured() {
  if (!isConfigured() || !(process.env.TELEGRAM_WEBHOOK_SECRET || "").trim()) {
    throw new ApiError(
      503,
      "TELEGRAM_NOT_SET_UP",
      "Telegram is not set up yet. Add TELEGRAM_BOT_TOKEN and TELEGRAM_WEBHOOK_SECRET to backend/.env."
    );
  }
}

// Compares the secret header without leaking its length through timing.
function secretMatches(provided) {
  const expected = (process.env.TELEGRAM_WEBHOOK_SECRET || "").trim();
  const given = typeof provided === "string" ? provided.trim() : "";
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function freshUser(userId) {
  return User.findById(userId).select("+telegramChatId");
}

// GET /api/telegram/status -> the Telegram box in Settings.
async function getStatus(req, res) {
  const user = await freshUser(req.user._id);
  res.json({
    success: true,
    data: {
      linked: Boolean(user.telegramChatId),
      reminders: Boolean(user.telegramChatId && user.telegramReminders),
      canUseReminders: await hasTelegramReminders(user),
      linkedAt: user.telegramLinkedAt || null,
      botUsername: botUsername() || null
    }
  });
}

// POST /api/telegram/link-code -> { code, startUrl, expiresAt } for the "Link Telegram" button.
async function createLinkCode(req, res) {
  assertLinkConfigured();
  const { code, expiresAt } = await TelegramLinkCode.issue(req.user._id);
  res.status(201).json({
    success: true,
    message: "Open the link in Telegram and press Start.",
    data: {
      code,
      expiresAt,
      botUsername: botUsername(),
      startUrl: `https://t.me/${botUsername()}?start=${encodeURIComponent(code)}`
    }
  });
}

// POST /api/telegram/unlink -> forget the chat id and turn reminders off.
async function unlink(req, res) {
  const before = await freshUser(req.user._id);
  await User.updateOne(
    { _id: req.user._id },
    { $unset: { telegramChatId: 1 }, $set: { telegramReminders: false, telegramLinkedAt: null } }
  );
  // The old chat goes back to the default menu. Best-effort: never fails the unlink.
  if (before && before.telegramChatId) await clearChatMenu(before.telegramChatId);
  res.json({ success: true, message: "Telegram unlinked.", data: { linked: false, reminders: false } });
}

// PATCH /api/telegram/reminders body: { enabled } -> turn reminders on or off.
async function setReminders(req, res) {
  const { enabled } = req.body || {};
  if (typeof enabled !== "boolean") {
    throw new ApiError(400, "VALIDATION_ERROR", "enabled must be true or false.");
  }

  const user = await freshUser(req.user._id);
  if (!user.telegramChatId) {
    throw new ApiError(409, "TELEGRAM_NOT_LINKED", "Link Telegram before turning reminders on.");
  }
  if (enabled && !(await hasTelegramReminders(user))) {
    throw new ApiError(
      403,
      "PLAN_LIMIT_REACHED",
      "Telegram reminders are not included in your current plan. Upgrade to turn them on."
    );
  }

  user.telegramReminders = enabled;
  await user.save();
  res.json({
    success: true,
    message: enabled ? "Telegram reminders are on." : "Telegram reminders are off.",
    data: { linked: true, reminders: user.telegramReminders }
  });
}

async function handleStart(chatId, code) {
  if (!code) {
    await sendMessage(chatId, START_HELP);
    return;
  }

  // One Telegram chat belongs to one account, so two people cannot both receive the same messages.
  // Checked before redeeming, so a blocked attempt does not burn the code.
  const chatIdText = String(chatId);
  const alreadyLinked = await User.exists({ telegramChatId: chatIdText });
  if (alreadyLinked) {
    await sendMessage(chatId, ALREADY_LINKED);
    return;
  }

  const link = await TelegramLinkCode.redeem(code);
  if (!link) {
    await sendMessage(chatId, INVALID_CODE);
    return;
  }

  const user = await User.findById(link.user).select("+telegramChatId");
  if (!user || user.isActive === false) {
    await sendMessage(chatId, NOT_ACTIVE);
    return;
  }

  const reminders = await hasTelegramReminders(user);
  user.telegramChatId = chatIdText;
  user.telegramReminders = reminders;
  user.telegramLinkedAt = new Date();
  try {
    await user.save();
  } catch (error) {
    // Another account linked this chat between the check above and this save (unique index).
    if (error && error.code === 11000) {
      await sendMessage(chatId, ALREADY_LINKED);
      return;
    }
    throw error;
  }

  // The menu first, so the welcome is the last message and the menu already shows the user's commands.
  await setChatMenu(chatId, user.role);
  const hello = `🎉 Telegram linked! Hi ${user.name}, I'm Ushi.`;
  await sendMessage(
    chatId,
    reminders
      ? [
        hello,
        "I'll message you here about your pickups: new assignments, reminders, delays and cancellations, so no food gets left behind.",
        "Reminders are on. Send /help to see what I can do, or /stop to take a break."
      ].join("\n")
      : [
        hello,
        "Telegram reminders need a paid plan for hosts. Once you upgrade, turn them on in Settings → Telegram and I'll start sending updates."
      ].join("\n")
  );
}

async function handleStop(chatId) {
  const user = await User.findOne({ telegramChatId: String(chatId) }).select("+telegramChatId");
  if (!user) {
    await sendMessage(chatId, NOT_LINKED);
    return;
  }
  user.telegramReminders = false;
  await user.save();
  await sendMessage(chatId, STOPPED);
}

// /status: which account this chat belongs to and whether reminders are on. Shows the name and role
// only (no email or phone), since anyone holding this chat already receives that account's updates.
async function handleStatus(chatId) {
  const user = await User.findOne({ telegramChatId: String(chatId) }).select("+telegramChatId");
  if (!user) {
    await sendMessage(chatId, NOT_LINKED);
    return;
  }

  let reminders;
  if (!(await hasTelegramReminders(user))) {
    reminders = "🔕 Reminders: off. Telegram reminders need a paid plan for hosts.";
  } else if (user.telegramReminders) {
    reminders = "🔔 Reminders: on. I'll message you about your pickups. Send /stop to pause.";
  } else {
    reminders = "🔕 Reminders: off. Turn them on in Settings → Telegram, or send /resume, whenever you're ready.";
  }

  const lines = ["Here's how things look 📋", `👤 Linked to ${user.name} (${ROLE_NAMES[user.role] || user.role})`, reminders];
  if (user.telegramLinkedAt) {
    const since = new Date(user.telegramLinkedAt).toLocaleDateString("en-GB", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "Asia/Dhaka"
    });
    lines.push(`📅 Linked since ${since}`);
  }
  await sendMessage(chatId, lines.join("\n"));
}

async function linkedUser(chatId) {
  return User.findOne({ telegramChatId: String(chatId) }).select("+telegramChatId");
}

async function handleResume(chatId, user) {
  if (!(await hasTelegramReminders(user))) return sendMessage(chatId, RESUME_NEEDS_PLAN);
  if (user.telegramReminders) return sendMessage(chatId, ALREADY_ON);
  user.telegramReminders = true;
  await user.save();
  return sendMessage(chatId, RESUMED);
}

// /help for a linked chat lists that role's commands and refreshes the chat's menu, so a role
// change (or a menu set before this feature) catches up the next time someone asks for help.
async function handleHelp(chatId) {
  const user = await linkedUser(chatId);
  if (!user) return sendMessage(chatId, HELP);
  await setChatMenu(chatId, user.role);
  return sendMessage(chatId, helpText(user));
}

// Everything except /start and /help needs a linked, active account.
async function handleLinkedCommand(chatId, command) {
  if (!["/stop", "/status", "/resume"].includes(command) && !isCommand(command)) {
    return sendMessage(chatId, UNKNOWN_COMMAND);
  }
  const user = await linkedUser(chatId);
  if (!user) return sendMessage(chatId, NOT_LINKED);
  if (user.isActive === false) return sendMessage(chatId, NOT_ACTIVE);
  if (command === "/stop") return handleStop(chatId);
  if (command === "/status") return handleStatus(chatId);
  if (command === "/resume") return handleResume(chatId, user);
  const reply = await runCommand(command, user);
  return sendMessage(chatId, reply || UNKNOWN_COMMAND);
}

// Typed words instead of a command ("what is my update?").
async function handlePlainWords(chatId, text) {
  const user = await linkedUser(chatId);
  const command = matchPlainWords(text, user && user.role);
  if (command === "/help") return handleHelp(chatId);
  if (!user) return sendMessage(chatId, command ? NOT_LINKED : START_HELP);
  if (!command) return sendMessage(chatId, UNKNOWN_COMMAND);
  return handleLinkedCommand(chatId, command);
}

async function handleMessage(message) {
  const chatId = message && message.chat && message.chat.id;
  const chatType = message && message.chat && message.chat.type;
  const text = message && typeof message.text === "string" ? message.text.trim() : "";
  if (!chatId || !text) return;

  if (chatType !== "private") {
    await sendMessage(chatId, PRIVATE_ONLY);
    return;
  }

  if (!text.startsWith("/")) return handlePlainWords(chatId, text);

  // Telegram may send "/status@BotName" when a command is picked from the menu; drop the bot name.
  const [word, ...rest] = text.split(/\s+/);
  const command = word.split("@")[0].toLowerCase();
  if (command === "/start") return handleStart(chatId, rest[0]);
  if (command === "/help") return handleHelp(chatId);
  return handleLinkedCommand(chatId, command);
}

// POST /api/telegram/webhook -> Telegram calls this. The secret header proves the request is real.
async function webhook(req, res) {
  assertWebhookConfigured();
  if (!secretMatches(req.get("x-telegram-bot-api-secret-token"))) {
    throw new ApiError(401, "TELEGRAM_BAD_SECRET", "The webhook secret is missing or wrong.");
  }

  // Answer 200 after the secret check, even for updates we ignore, so Telegram does not retry them.
  const message = req.body && req.body.message;
  if (message) await handleMessage(message);
  res.json({ ok: true });
}

module.exports = { getStatus, createLinkCode, unlink, setReminders, webhook };
