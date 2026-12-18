// What a user has used of their plan, and any plan waiting to start (#80), for GET /api/subscriptions/me
// and the "My plan" box. Read-only: it only calls the existing counting helpers.
//
// - AI requests: aiUsage (utils/gemini.js, #68) counts this month's requests against the plan's limit.
// - Active events: activeEventLimit (utils/activeEvents.js, #70) counts draft and published events
//   whose date hasn't passed, against the plan's limit.
const Subscription = require("../models/Subscription");
const { aiUsage } = require("./gemini");
const { activeEventLimit } = require("./activeEvents");
const { findPlan } = require("./plans");

// { aiRequests: { used, limit, resetsOn }, activeEvents: { used, limit } } for the user's current plan.
async function planUsage(user, now = new Date()) {
  const [ai, events] = await Promise.all([aiUsage(user, now), activeEventLimit(user, { now })]);
  return {
    aiRequests: { used: ai.used, limit: ai.limit, resetsOn: ai.resetsOn },
    activeEvents: { used: events.used, limit: events.limit }
  };
}

// The next plan that hasn't started yet (a scheduled downgrade): { plan, startsAt, endsOn }, or null.
async function scheduledPlanFor(userId, now = new Date()) {
  const next = await Subscription.findOne({ user: userId, status: "active", startsAt: { $gt: now } }).sort({ startsAt: 1 }).lean();
  return next ? { plan: findPlan(next.plan), startsAt: next.startsAt, endsOn: next.endsAt } : null;
}

module.exports = { planUsage, scheduledPlanFor };
