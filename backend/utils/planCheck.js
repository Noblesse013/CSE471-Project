// Plan limits and benefits for AI help, events and reports (#68, #70, #71, #100), asked in one place.
//
//   const { checkLimit, hasBenefit, planLimitError, planBenefitError } = require("../utils/planCheck");
//   const check = await checkLimit(user, "activeEvents", used);   // { allowed, limit, used, plan }
//   if (!check.allowed) throw planLimitError(check, "active events");
//   if (!(await hasBenefit(user, "downloadableReports"))) throw planBenefitError("Downloadable reports", "Plus");
//
// The plans themselves belong to #75 (utils/plans.js) and the shared check to #76
// (utils/planLimits.js: getPlan, checkPlanLimit, hasBenefit). When utils/planLimits.js exists it
// is used automatically, so every limit lives in ONE table. Until then every account is on
// Starter, as #88 says ("Until then, use the Starter limits from #75"): no subscription is Starter.
// The active-event cap is the one exception: without real plans it would lock out hosts who
// already have an event, so activeEvents is unlimited (limit: null) until #76 lands.
//
// Keys used here (they must exist in the #75 table):
//   limits:   activeEvents, aiRequestsPerMonth, budgetOptionsPerEvent
//   benefits: downloadableReports (Plus), detailedReports (Pro), consolidatedReports (Enterprise)
//
// Tests replace planCheck.sharedPlanLimits to try other plans (see tests/helpers/plans.js).
const { ApiError } = require("./apiResponse");

// Starter, copied from the #75 table only until #76 is merged. Don't add plans here.
const STARTER = Object.freeze({
  plan: "starter",
  limits: Object.freeze({ activeEvents: 1, aiRequestsPerMonth: 10, budgetOptionsPerEvent: 1 }),
  benefits: Object.freeze([])
});

// The shared plan check (#76), or null while it isn't merged yet.
function sharedPlanLimits() {
  try {
    return require("./planLimits");
  } catch (error) {
    // Only "the file isn't there". An error inside planLimits.js itself must still be seen.
    if (error.code === "MODULE_NOT_FOUND" && String(error.message).includes("'./planLimits'")) return null;
    throw error;
  }
}

// { allowed, limit, used, plan }: may `user` go past `used` of `key`? allowed is used < limit.
// limit is null when there is no cap yet (activeEvents before #76 is merged).
async function checkLimit(user, key, used = 0) {
  const shared = module.exports.sharedPlanLimits();
  if (shared) return shared.checkPlanLimit(user, key, used);
  // No real plans until #76 merges. Capping active events now would stop existing hosts from
  // creating another event, so the cap stays off; the other limits keep Starter's values (#88).
  if (key === "activeEvents") return { allowed: true, limit: null, used, plan: STARTER.plan };
  const limit = STARTER.limits[key];
  if (limit === undefined) throw new Error(`checkLimit: unknown plan limit "${key}"`);
  return { allowed: used < limit, limit, used, plan: STARTER.plan };
}

// Does the user's plan include `key` (e.g. "downloadableReports")?
async function hasBenefit(user, key) {
  const shared = module.exports.sharedPlanLimits();
  if (shared) return Boolean(await shared.hasBenefit(user, key));
  return STARTER.benefits.includes(key);
}

// "starter" -> "Starter". Accepts a plan key or a plan object with a name or key.
function planLabel(plan) {
  const text = plan && typeof plan === "object" ? plan.name || plan.key || plan.id : plan;
  if (!text) return "current";
  const word = String(text);
  return word.charAt(0).toUpperCase() + word.slice(1);
}

// The one refusal for a reached limit: 403 PLAN_LIMIT_REACHED with the limit, the plan and an upgrade hint.
//   what: "active events", "AI requests this month", ...
function planLimitError(check, what, { hint = "Upgrade your plan for more." } = {}) {
  return new ApiError(403, "PLAN_LIMIT_REACHED",
    `Your ${planLabel(check.plan)} plan allows ${check.limit} ${what}. ${hint}`.trim());
}

// The refusal for a benefit the plan doesn't include (e.g. downloadable reports, #100):
// 403 PLAN_UPGRADE_REQUIRED, naming the first plan that has it.
//   planBenefitError("Downloadable reports", "Plus")
function planBenefitError(what, firstPlan) {
  return new ApiError(403, "PLAN_UPGRADE_REQUIRED",
    `${what} come with the ${firstPlan} plan and above. Upgrade your plan to use them.`);
}

module.exports = { checkLimit, hasBenefit, planLimitError, planBenefitError, planLabel, sharedPlanLimits, STARTER };
