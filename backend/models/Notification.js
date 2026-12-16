const mongoose = require("mongoose");

// #87 What happened when the same message was sent to Telegram. "skipped" means the user is not
// linked or has reminders off, so there was nothing to send.
const telegramSchema = new mongoose.Schema({
  status: { type: String, enum: ["sent", "failed", "skipped"], required: true },
  error: { type: String, trim: true, maxlength: 500 },
  at: { type: Date, default: Date.now, required: true }
}, { _id: false });

// An in-app notification for one user (the bell in the navbar). Create them with utils/notify.js.
const notificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  read: { type: Boolean, default: false },
  telegram: { type: telegramSchema, default: undefined }
}, { timestamps: { createdAt: true, updatedAt: false } });

// The bell lists a user's newest notifications first.
notificationSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
