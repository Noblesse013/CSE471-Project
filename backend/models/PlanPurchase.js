const mongoose = require("mongoose");
const { PAID_PLAN_KEYS } = require("../utils/plans");

// One plan bought through the shared checkout (#80). Created when the host starts the checkout,
// so the payment knows which plan it is for (the payment's refId is this record's id). The paid
// step (utils/subscriptionPayments.js) changes it once:
//
//   pending -> applying -> applied   the subscription change was made
//                       -> failed    the money is paid but the change failed: kept for review
//
// Never deleted, so every payment can be traced to the subscription change it made.
const PURCHASE_STATUSES = Object.freeze(["pending", "applying", "applied", "failed"]);
// What the paid step did (see decidePlanChange in utils/subscriptionPayments.js).
const PURCHASE_ACTIONS = Object.freeze(["started", "extended", "upgraded", "downgrade_scheduled"]);

const planPurchaseSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    plan: { type: String, enum: PAID_PLAN_KEYS, required: true },
    // The price and rate used when the checkout started; the payment keeps the same rate.
    priceUsd: { type: Number, required: true, min: 0 },
    amountBdt: { type: Number, required: true, min: 0 },
    rateUsed: { type: Number, required: true, min: 0 },
    // The one payment for this purchase. Unique, so a payment can never apply two purchases.
    payment: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", default: null },
    status: { type: String, enum: PURCHASE_STATUSES, default: "pending" },
    action: { type: String, enum: [...PURCHASE_ACTIONS, null], default: null },
    // The plan the host had when it was applied (null = Starter), and the subscription it made or extended.
    fromPlan: { type: String, default: null },
    subscription: { type: mongoose.Schema.Types.ObjectId, ref: "Subscription", default: null },
    appliedAt: { type: Date, default: null },
    error: { type: String, trim: true, maxlength: 300, default: null }
  },
  { timestamps: true, collection: "planpurchases" }
);

planPurchaseSchema.index({ payment: 1 }, { unique: true, partialFilterExpression: { payment: { $type: "objectId" } } });

module.exports = mongoose.model("PlanPurchase", planPurchaseSchema);
Object.assign(module.exports, { PURCHASE_STATUSES, PURCHASE_ACTIONS });
