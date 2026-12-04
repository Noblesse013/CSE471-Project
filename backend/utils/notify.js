// The shared in-app notification helper (#20). Anyone can use it: admin decisions (#20),
// invitations and RSVPs (#14), and so on. The user sees it under the bell in the navbar
// (GET /api/notifications).
//
//   const { notify } = require("../utils/notify");
//   await notify(user._id, "You are approved.");
//
// Keep messages short and plain text. Never put private file links or passwords in them.
const Notification = require("../models/Notification");

const MAX_MESSAGE = 1000;

// Creates one unread notification for userId and returns it.
async function notify(userId, message) {
  const text = String(message || "").trim().slice(0, MAX_MESSAGE);
  if (!userId || !text) throw new Error("notify(userId, message) needs a user id and a message.");
  return Notification.create({ user: userId, message: text });
}

module.exports = { notify };
