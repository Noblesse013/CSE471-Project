// What a user has used of their plan, and any plan waiting to start (#80), for GET /api/subscriptions/me
// and the "My plan" box. Read-only: it only counts and reads.
//
// - AI requests: the count comes from the AI usage log (utils/gemini.js, aiUsage); the limit from the
//   user's plan through the shared plan check (utils/planLimits.js).
// - Active events: counted here. An event is active while it is a draft or published and its date
//   hasn't passed (the same rule as #70). When #70's utils/activeEvents.js is on main, use its count instead.
const Event = require("../models/Event");
const Subscription = require("../models/Subscription");
const { aiUsage } = require("./gemini");
const { checkPlanLimit } = require("./planLimits");
const { findPlan } = require("./plans");

const ACTIVE_EVENT_STATUSES = Object.freeze(["draft", "published"]);

// How many active events (draft or published, date not passed) the user owns.
function countActiveEvents(userId, now = new Date()) {
  return Event.countDocuments({ owner: userId, status: { $in: ACTIVE_EVENT_STATUSES }, eventDate: { $gte: now } });
}

// { aiRequests: { used, limit, resetsOn }, activeEvents: { used, limit } } for the user's current plan.
async function planUsage(user, now = new Date()) {
  const [ai, events] = await Promise.all([aiUsage(user, now), countActiveEvents(user._id, now)]);
  const [aiCheck, eventCheck] = await Promise.all([
    checkPlanLimit(user, "aiRequestsPerMonth", ai.used, now),
    checkPlanLimit(user, "activeEvents", events, now)
  ]);
  return {
    aiRequests: { used: ai.used, limit: aiCheck.limit, resetsOn: ai.resetsOn },
    activeEvents: { used: events, limit: eventCheck.limit }
  };
}

// The next plan that hasn't started yet (a scheduled downgrade): { plan, startsAt, endsOn }, or null.
async function scheduledPlanFor(userId, now = new Date()) {
  const next = await Subscription.findOne({ user: userId, status: "active", startsAt: { $gt: now } }).sort({ startsAt: 1 }).lean();
  return next ? { plan: findPlan(next.plan), startsAt: next.startsAt, endsOn: next.endsAt } : null;
}

module.exports = { planUsage, scheduledPlanFor, countActiveEvents, ACTIVE_EVENT_STATUSES };
