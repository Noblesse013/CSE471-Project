// The logged-in user's own in-app notifications (#20), shown under the bell. Notifications are
// created with notify() from utils/notify.js. (controllers/notificationController.js is a
// different thing: pickup message previews.)
const mongoose = require("mongoose");
const Notification = require("../models/Notification");
const { ApiError } = require("../utils/apiResponse");

const LIMIT = 50;
const bad = (message) => new ApiError(400, "VALIDATION_ERROR", message);

// GET /api/notifications?unread=true   newest first, at most 50, plus how many are unread in total
async function listMyNotifications(req, res) {
  const { unread } = req.query;
  if (unread !== undefined && unread !== "true" && unread !== "false") throw bad("unread must be true or false.");
  const filter = { user: req.user._id };
  if (unread !== undefined) filter.read = unread !== "true";
  const [data, unreadCount] = await Promise.all([
    Notification.find(filter).sort({ createdAt: -1, _id: -1 }).limit(LIMIT),
    Notification.countDocuments({ user: req.user._id, read: false })
  ]);
  res.json({ success: true, count: data.length, unreadCount, data });
}

// PUT /api/notifications/read   body: { ids: [...] } or { all: true }   marks them read
// Only the user's own notifications change; ids of other people's are ignored.
async function markMyNotificationsRead(req, res) {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const hasIds = body.ids !== undefined;
  if (hasIds === (body.all === true)) throw bad("Send either ids (a list) or all: true.");
  const filter = { user: req.user._id, read: false };
  if (hasIds) {
    if (!Array.isArray(body.ids) || !body.ids.length || body.ids.length > 100) throw bad("ids must be a list of 1 to 100 ids.");
    if (body.ids.some((id) => typeof id !== "string" || !mongoose.isValidObjectId(id) || !/^[0-9a-fA-F]{24}$/.test(id))) {
      throw new ApiError(400, "INVALID_ID", "Invalid notification id.");
    }
    filter._id = { $in: body.ids };
  }
  const result = await Notification.updateMany(filter, { $set: { read: true } });
  const unreadCount = await Notification.countDocuments({ user: req.user._id, read: false });
  res.json({ success: true, message: `${result.modifiedCount} notification(s) marked as read.`, updated: result.modifiedCount, unreadCount });
}

module.exports = { listMyNotifications, markMyNotificationsRead };
