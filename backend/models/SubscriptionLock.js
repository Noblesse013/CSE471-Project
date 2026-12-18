const mongoose = require("mongoose");

// A short per-user lock for changing subscriptions (#80). Two payments for the same host can be
// confirmed at the same moment (two tabs, or a callback and an IPN for different payments); the
// paid step holds this lock while it reads and changes the host's subscriptions, so the periods it
// writes never overlap. One document per user (unique). A lock whose lockedUntil has passed is free,
// so a crashed request can't block the user for long.
const subscriptionLockSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    lockedUntil: { type: Date, required: true },
    // Who holds it, so only the holder can release it.
    token: { type: String, default: null }
  },
  { collection: "subscriptionlocks" }
);

module.exports = mongoose.model("SubscriptionLock", subscriptionLockSchema);
