// Plans and each user's subscription (#75). The plan table lives in utils/plans.js.
const Subscription = require("../models/Subscription");
const { listPlans, findPlan, DEFAULT_PLAN } = require("../utils/plans");
const { planUsage, scheduledPlanFor } = require("../utils/subscriptionUsage");

// Decision #91 (Option A): only hosts buy plans.
const BUYER_ROLES = Object.freeze(["host"]);

// GET /api/plans (public) -> every plan, cheapest first, with its USD price, limits and benefits.
async function getPlans(req, res) {
  res.json({ success: true, data: listPlans() });
}

// GET /api/subscriptions/me -> the logged-in user's current plan and when it ends.
//   { plan, status: "active" | "free", startsAt, endsOn, canBuyPlans, usage, scheduled }
// usage and scheduled (a plan waiting to start, or null) come from utils/subscriptionUsage.js (#80).
// No current subscription (none, or the last one ended) is Starter, with status "free".
async function getMySubscription(req, res) {
  const subscription = await Subscription.currentFor(req.user._id);
  const plan = subscription ? findPlan(subscription.plan) : findPlan(DEFAULT_PLAN);
  res.json({
    success: true,
    data: {
      plan,
      status: subscription ? "active" : "free",
      startsAt: subscription ? subscription.startsAt : null,
      endsOn: subscription ? subscription.endsAt : null,
      canBuyPlans: BUYER_ROLES.includes(req.user.role),
      usage: await planUsage(req.user),
      scheduled: await scheduledPlanFor(req.user._id)
    }
  });
}

module.exports = { getPlans, getMySubscription, BUYER_ROLES };
