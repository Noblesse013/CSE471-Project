// The shared plan-limit check (#76): the one place every feature asks before a limited action.
//
//   const { checkPlanLimit, hasBenefit, planLimitError } = require("../utils/planLimits");
//   const used = await Event.countDocuments({ owner: user._id, ... });  // the CALLER counts
//   const check = await checkPlanLimit(user, "activeEvents", used);       // { allowed, limit, used, plan }
//   if (!check.allowed) throw planLimitError(check, "active events");
//   if (await hasBenefit(user, "telegramReminders")) ...
//
// The numbers come from the plan table (#75, utils/plans.js); nothing is copied here. A user's
// plan is their current subscription; no subscription, or one that has ended, is Starter.
const Subscription = require("../models/Subscription");
const { PLANS, DEFAULT_PLAN, LIMIT_KEYS, BENEFIT_KEYS, findPlan } = require("./plans");
const { ApiError } = require("./apiResponse");

// Decision #91 (Option A): hosts buy plans. Coordinators, collectors and donors get Telegram
// reminders free, whatever their plan.
const FREE_BENEFITS_BY_ROLE = Object.freeze({
  coordinator: Object.freeze(["telegramReminders"]),
  collector: Object.freeze(["telegramReminders"]),
  donor: Object.freeze(["telegramReminders"])
});

// Where the "upgrade" hint sends people.
const UPGRADE_PATH = "/plans";

const userIdOf = (user) => (user && (user._id || user.id)) || null;

// The user's current plan from the #75 table ({ key, name, priceUsd, limits, benefits, features }).
// An expired or ended subscription counts as Starter.
async function getPlan(user, now = new Date()) {
  const subscription = await Subscription.currentFor(userIdOf(user), now);
  return (subscription && findPlan(subscription.plan)) || PLANS[DEFAULT_PLAN];
}

// May the user go past `used` of `key`? -> { allowed, limit, used, plan }, plan being the plan key.
// The caller counts `used` (events, AI requests this month, budget options); this only compares.
async function checkPlanLimit(user, key, used = 0, now = new Date()) {
  if (!LIMIT_KEYS.includes(key)) throw new Error(`checkPlanLimit: unknown plan limit "${key}"`);
  if (!Number.isFinite(used) || used < 0) throw new TypeError(`checkPlanLimit: used must be a number 0 or more, got ${used}`);
  const plan = await getPlan(user, now);
  const limit = plan.limits[key];
  return { allowed: used < limit, limit, used, plan: plan.key };
}

// Does the user's plan (or, for #91's free roles, their role) include `key`?
async function hasBenefit(user, key, now = new Date()) {
  if (!BENEFIT_KEYS.includes(key)) throw new Error(`hasBenefit: unknown plan benefit "${key}"`);
  const free = user && FREE_BENEFITS_BY_ROLE[user.role];
  if (free && free.includes(key)) return true;
  const plan = await getPlan(user, now);
  return plan.benefits.includes(key);
}

// The one refusal for every limit: 403 PLAN_LIMIT_REACHED with the limit, the plan and an upgrade hint.
//   check: what checkPlanLimit returned. what: "active events", "AI requests this month", ...
// The page gets the same facts as data in error.details: { limit, used, plan, upgradePath }.
function planLimitError(check, what, { hint = "Upgrade your plan for more." } = {}) {
  const plan = findPlan(check.plan);
  const name = plan ? plan.name : "current";
  return new ApiError(
    403,
    "PLAN_LIMIT_REACHED",
    `Your ${name} plan allows ${check.limit} ${what}. ${hint}`.trim(),
    { limit: check.limit, used: check.used, plan: check.plan, upgradePath: UPGRADE_PATH }
  );
}

module.exports = { getPlan, checkPlanLimit, hasBenefit, planLimitError, FREE_BENEFITS_BY_ROLE, UPGRADE_PATH };
