const mongoose = require("mongoose");
const { PAID_PLAN_KEYS, SUBSCRIPTION_DAYS } = require("../utils/plans");

// Which paid plan a user has (#75). One record per 30-day period; buying or renewing (#80) adds a
// new record. A user with no current record is on Starter, so Starter never has a record.
//
// A record counts only while status is "active" AND now is between startsAt and endsAt. A record
// whose endsAt has passed counts as expired even before anything sets its status to "expired",
// so the plan check (#76) never needs a scheduled job to be right.
const SUBSCRIPTION_STATUSES = Object.freeze(["active", "expired"]);
const DAY_MS = 24 * 60 * 60 * 1000;

const subscriptionSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    plan: { type: String, enum: PAID_PLAN_KEYS, required: true },
    status: { type: String, enum: SUBSCRIPTION_STATUSES, default: "active" },
    startsAt: { type: Date, default: Date.now },
    // Filled in as startsAt + 30 days when left out.
    endsAt: { type: Date },
    // The checkout payment (#78) that paid for this period. Null for one an admin or a seed created.
    payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", default: null },
    // When the "your plan ends soon" reminder was sent (#81), so it goes out once.
    reminderSentAt: { type: Date, default: null }
  },
  { timestamps: true }
);

subscriptionSchema.pre("validate", function setEnd() {
  if (this.startsAt && !this.endsAt) {
    this.endsAt = new Date(this.startsAt.getTime() + SUBSCRIPTION_DAYS * DAY_MS);
  }
  if (this.startsAt && this.endsAt && this.endsAt <= this.startsAt) {
    this.invalidate("endsAt", "endsAt must be after startsAt.");
  }
});

// Finding a user's current subscription.
subscriptionSchema.index({ user: 1, status: 1, endsAt: -1 });

// The subscription that counts for userId at `now`, or null (Starter). If periods overlap, the one
// that runs longest wins.
subscriptionSchema.statics.currentFor = function currentFor(userId, now = new Date()) {
  if (!userId || !mongoose.isValidObjectId(userId)) return Promise.resolve(null);
  return this.findOne({ user: userId, status: "active", startsAt: { $lte: now }, endsAt: { $gt: now } })
    .sort({ endsAt: -1 })
    .lean();
};

const Subscription = mongoose.model("Subscription", subscriptionSchema);
Subscription.SUBSCRIPTION_STATUSES = SUBSCRIPTION_STATUSES;

module.exports = Subscription;
