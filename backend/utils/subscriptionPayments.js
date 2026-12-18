// Buying a plan (#80). The money goes through the ONE shared sandbox checkout (#78); this file is
// what happens around it. It registers the "subscription" purpose with the checkout (bottom of this
// file), whose paid step runs only after the backend validated the payment with SSLCOMMERZ (#79):
//
//   startPlanCheckout(user, "plus")  -> { url, purchase }   the browser goes to the payment page
//   onPaid(payment) -> applyPlanPurchase(payment)            changes the host's subscription once
//
// Rules:
// - The amount is the plan's priceUsd (utils/plans.js) at the admin's rate (#77), worked out here.
//   The browser never sends an amount. The payment keeps the rate it used.
// - applyPlanPurchase is safe to call again with the same payment: a repeat finds the purchase
//   already applied and changes nothing. One payment applies at most one purchase.
// - If it fails, the checkout keeps the payment paid and saves the error for review; the purchase
//   is marked failed with the same error.
const crypto = require("node:crypto");
const Subscription = require("../models/Subscription");
const PlanPurchase = require("../models/PlanPurchase");
const SubscriptionLock = require("../models/SubscriptionLock");
const { findPlan, PLAN_KEYS, SUBSCRIPTION_DAYS } = require("./plans");
const { usdToBdt } = require("./exchangeRate");
const { ApiError } = require("./apiResponse");
const checkout = require("./checkout");

const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_MS = SUBSCRIPTION_DAYS * DAY_MS;
const LOCK_TTL_MS = 30 * 1000;
const LOCK_WAIT_MS = 10 * 1000;
const LOCK_RETRY_MS = 25;
const PLANS_PAGE = "/plans";

// How high a plan is: starter 0, plus 1, pro 2, enterprise 3.
const rankOf = (planKey) => PLAN_KEYS.indexOf(planKey);

// The paid plan for `planKey`, or a 400 for Starter (free) and unknown plans.
function buyablePlan(planKey) {
  const plan = typeof planKey === "string" ? findPlan(planKey) : null;
  if (!plan) throw new ApiError(400, "UNKNOWN_PLAN", "Choose one of the plans: plus, pro or enterprise.");
  if (!(plan.priceUsd > 0)) throw new ApiError(400, "PLAN_IS_FREE", "Starter is free, so there is nothing to pay.");
  return plan;
}

// Starts the checkout for `user` buying `planKey`. Records the purchase first (the payment points
// at it), then opens the SSLCOMMERZ page. Returns { url, purchase, payment }.
async function startPlanCheckout(user, planKey) {
  const plan = buyablePlan(planKey);
  const { amountBdt, rateUsed } = await usdToBdt(plan.priceUsd);
  const purchase = await PlanPurchase.create({ user: user._id, plan: plan.key, priceUsd: plan.priceUsd, amountBdt, rateUsed });
  try {
    const { payment, url } = await checkout.startCheckout({
      user, purpose: "subscription", refId: purchase._id, amountBdt, rateUsed, productName: `Utshob ${plan.name} plan (${SUBSCRIPTION_DAYS} days)`
    });
    await PlanPurchase.updateOne({ _id: purchase._id }, { $set: { payment: payment._id } });
    purchase.payment = payment._id;
    return { url, purchase, payment };
  } catch (error) {
    await PlanPurchase.updateOne({ _id: purchase._id }, { $set: { status: "failed", error: `The payment page couldn't be opened: ${error.code || error.message}`.slice(0, 300) } });
    throw error;
  }
}

/**
 * THE plan-change rules, in one place. Pure: it only decides; applyPlanPurchase writes.
 *   planKey  the paid plan just bought
 *   running  the subscription that counts now (Subscription.currentFor), or null (Starter)
 *   queue    the host's later subscriptions that haven't started yet (scheduled downgrades), oldest first
 * Returns { action, create, extendTo, endRunning, chainFrom }:
 *   create     { plan, startsAt, endsAt } for a new subscription record, or null
 *   extendTo   the running subscription's new endsAt, or null
 *   endRunning true when the running subscription ends now (kept, marked expired)
 *   chainFrom  where the queued subscriptions must start so nothing overlaps (they keep their lengths)
 *
 * - No running plan: start now for 30 days.
 * - Same plan as the running one: its end moves 30 days later.
 * - Higher plan: starts now for 30 days; the running one ends now. No proration.
 * - Lower paid plan: starts when the running plan (and anything already queued) ends, for 30 days.
 *   The running plan keeps working until then.
 */
function decidePlanChange({ planKey, running, queue = [], now = new Date() }) {
  const lastEnd = queue.length ? queue[queue.length - 1].endsAt : running && running.endsAt;
  const fromNow = { plan: planKey, startsAt: now, endsAt: new Date(now.getTime() + PERIOD_MS) };

  if (!running) {
    return { action: "started", create: fromNow, extendTo: null, endRunning: false, chainFrom: fromNow.endsAt };
  }
  if (planKey === running.plan) {
    const extendTo = new Date(new Date(running.endsAt).getTime() + PERIOD_MS);
    return { action: "extended", create: null, extendTo, endRunning: false, chainFrom: extendTo };
  }
  if (rankOf(planKey) > rankOf(running.plan)) {
    return { action: "upgraded", create: fromNow, extendTo: null, endRunning: true, chainFrom: fromNow.endsAt };
  }
  const startsAt = new Date(lastEnd);
  return {
    action: "downgrade_scheduled",
    create: { plan: planKey, startsAt, endsAt: new Date(startsAt.getTime() + PERIOD_MS) },
    extendTo: null,
    endRunning: false,
    chainFrom: null
  };
}

// Waits a few milliseconds.
const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Runs `fn` while holding the user's subscription lock, so two paid steps for one user never
// change their subscriptions at the same time. Throws 503 if the lock stays busy for too long.
async function withUserLock(userId, fn) {
  const token = crypto.randomUUID();
  const deadline = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    const now = new Date();
    try {
      // Takes a free (or expired) lock; a held lock makes the upsert hit the unique index.
      await SubscriptionLock.updateOne(
        { user: userId, lockedUntil: { $lte: now } },
        { $set: { lockedUntil: new Date(now.getTime() + LOCK_TTL_MS), token } },
        { upsert: true }
      );
      break;
    } catch (error) {
      if (error.code !== 11000) throw error;
      if (Date.now() > deadline) throw new ApiError(503, "SUBSCRIPTION_BUSY", "Your plan is being changed by another payment. Try again in a moment.");
      await pause(LOCK_RETRY_MS);
    }
  }
  try {
    return await fn();
  } finally {
    await SubscriptionLock.updateOne({ user: userId, token }, { $set: { lockedUntil: new Date(0), token: null } });
  }
}

// Reads the host's subscriptions and makes the change decidePlanChange chose. Returns
// { action, fromPlan, subscriptionId }. Call only inside withUserLock.
async function changeSubscription(userId, planKey, paymentId, now = new Date()) {
  const running = await Subscription.currentFor(userId, now);
  const queue = await Subscription.find({ user: userId, status: "active", startsAt: { $gt: now } }).sort({ startsAt: 1 }).lean();
  const decision = decidePlanChange({ planKey, running, queue, now });

  if (decision.endRunning) {
    await Subscription.updateOne({ _id: running._id }, { $set: { status: "expired", endsAt: now } });
  }
  if (decision.extendTo) {
    await Subscription.updateOne({ _id: running._id }, { $set: { endsAt: decision.extendTo } });
  }
  // Queued (downgrade) periods move so they start after the new or longer period, one after another.
  if (decision.chainFrom) {
    let startsAt = decision.chainFrom;
    for (const later of queue) {
      const endsAt = new Date(startsAt.getTime() + (new Date(later.endsAt) - new Date(later.startsAt)));
      await Subscription.updateOne({ _id: later._id }, { $set: { startsAt, endsAt } });
      startsAt = endsAt;
    }
  }
  let subscriptionId = running ? running._id : null;
  if (decision.create) {
    const created = await Subscription.create({ user: userId, ...decision.create, payment: paymentId });
    subscriptionId = created._id;
  }
  return { action: decision.action, fromPlan: running ? running.plan : null, subscriptionId };
}

// The paid step for a plan payment (#79 validated it first). Changes the host's subscription once
// and marks the purchase applied. Returns { purchase, alreadyApplied }.
async function applyPlanPurchase(payment) {
  const purchase = await PlanPurchase.findById(payment.refId);
  if (!purchase) throw new ApiError(404, "PURCHASE_NOT_FOUND", "No plan purchase belongs to this payment.");
  if (!purchase.payment || !purchase.payment.equals(payment._id)) {
    throw new ApiError(409, "PAYMENT_MISMATCH", "This payment doesn't belong to this plan purchase.");
  }
  if (purchase.status === "applied") return { purchase, alreadyApplied: true };

  // Only one request moves a pending purchase on, so repeated callbacks can't apply it twice.
  const claimed = await PlanPurchase.findOneAndUpdate(
    { _id: purchase._id, status: "pending", payment: payment._id },
    { $set: { status: "applying" } },
    { new: true }
  );
  if (!claimed) {
    const latest = await PlanPurchase.findById(purchase._id);
    if (latest.status === "applied") return { purchase: latest, alreadyApplied: true };
    throw new ApiError(409, "PURCHASE_NOT_PENDING", `This plan purchase is ${latest.status}; review it by hand.`);
  }

  try {
    const result = await withUserLock(claimed.user, () => changeSubscription(claimed.user, claimed.plan, payment._id));
    const applied = await PlanPurchase.findByIdAndUpdate(
      claimed._id,
      { $set: { status: "applied", action: result.action, fromPlan: result.fromPlan, subscription: result.subscriptionId, appliedAt: new Date(), error: null } },
      { new: true }
    );
    return { purchase: applied, alreadyApplied: false };
  } catch (error) {
    await PlanPurchase.updateOne({ _id: claimed._id }, { $set: { status: "failed", error: String(error.message).slice(0, 300) } });
    throw error;
  }
}

checkout.registerPurpose("subscription", {
  onPaid: applyPlanPurchase,
  returnPath: () => PLANS_PAGE
});

module.exports = { startPlanCheckout, applyPlanPurchase, decidePlanChange, buyablePlan, withUserLock };
