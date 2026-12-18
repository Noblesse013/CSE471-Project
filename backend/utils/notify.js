// The shared notification helper (#20, extended in #87). Anyone can use it: admin decisions (#20),
// invitations and RSVPs (#14), pickups (#83-#87), match alerts, and so on. The user sees it under
// the bell in the navbar (GET /api/notifications) and, when they linked Telegram and turned
// reminders on (#86), the same text is sent to their Telegram chat.
//
//   const { notify } = require("../utils/notify");
//   await notify(user._id, "You are approved.");
//
// `notify` never throws because Telegram is down or not set up: the bell notification is saved
// first, and the Telegram result is recorded on it (`telegram.status`: sent / failed / skipped).
// Keep messages short and plain text. Never put private file links or passwords in them.
const Notification = require("../models/Notification");
const User = require("../models/User");
const { hasTelegramReminders } = require("./telegramAccess");
const { sendMessage } = require("./telegram");

const MAX_MESSAGE = 1000;

// Sends one saved notification to Telegram when the receiver is subscribed. Always resolves to
// { status, error?, at } and never throws.
async function sendToTelegram(userId, text) {
  const at = new Date();
  try {
    const user = await User.findById(userId).select("+telegramChatId");
    if (!user || !user.telegramChatId || !user.telegramReminders || !(await hasTelegramReminders(user))) {
      return { status: "skipped", at };
    }
    const result = await sendMessage(user.telegramChatId, text);
    if (result.ok) return { status: "sent", at };
    return { status: "failed", error: String(result.error || "Telegram send failed.").slice(0, 500), at };
  } catch (error) {
    return { status: "failed", error: String(error.message || "Telegram send failed.").slice(0, 500), at };
  }
}

// Creates one unread notification for userId. The Telegram copy is best-effort: it can fail
// without blocking the action that called notify().
async function notify(userId, message) {
  const text = String(message || "").trim().slice(0, MAX_MESSAGE);
  if (!userId || !text) throw new Error("notify(userId, message) needs a user id and a message.");
  const notification = await Notification.create({ user: userId, message: text });

  const telegram = await sendToTelegram(userId, text);
  try {
    notification.telegram = telegram;
    await Notification.updateOne({ _id: notification._id }, { $set: { telegram } });
  } catch (error) {
    // The bell notification already exists; never fail the caller over the delivery log.
    console.error("Couldn't save the Telegram delivery status:", error.message);
  }
  return notification;
}

module.exports = { notify, sendToTelegram };
