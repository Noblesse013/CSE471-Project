const mongoose = require("mongoose");

// An in-app notification for one user (the bell in the navbar). Create them with utils/notify.js.
const notificationSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  message: { type: String, required: true, trim: true, maxlength: 1000 },
  read: { type: Boolean, default: false }
}, { timestamps: { createdAt: true, updatedAt: false } });

// The bell lists a user's newest notifications first.
notificationSchema.index({ user: 1, createdAt: -1 });

module.exports = mongoose.model("Notification", notificationSchema);
