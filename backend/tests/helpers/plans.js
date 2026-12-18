// Plans for tests (#70, #71, #100). Stands in for the shared plan check (#76, utils/planLimits.js)
// so a test can put each user on any plan. Nothing here is used by the app itself.
//
//   const { usePlans, restorePlans } = require("./helpers/plans");
//   usePlans((user) => (user._id === PLUS_HOST._id ? "plus" : "starter"));
//   after(restorePlans);
//
// The limits are the #75 table. "roomy" is only for tests that aren't about plans but create many events.
const planCheck = require("../../utils/planCheck");

const PLANS = Object.freeze({
  starter: { limits: { activeEvents: 1, aiRequestsPerMonth: 10, budgetOptionsPerEvent: 1 }, benefits: [] },
  plus: { limits: { activeEvents: 3, aiRequestsPerMonth: 30, budgetOptionsPerEvent: 2 }, benefits: ["downloadableReports"] },
  pro: { limits: { activeEvents: 5, aiRequestsPerMonth: 60, budgetOptionsPerEvent: 5 }, benefits: ["downloadableReports", "detailedReports"] },
  enterprise: {
    limits: { activeEvents: 10, aiRequestsPerMonth: 100, budgetOptionsPerEvent: 10 },
    benefits: ["downloadableReports", "detailedReports", "consolidatedReports"]
  },
  roomy: { limits: { activeEvents: 1000, aiRequestsPerMonth: 1000, budgetOptionsPerEvent: 10 }, benefits: [] }
});

const original = planCheck.sharedPlanLimits;

// planFor(user) -> a key of PLANS. Replaces the shared plan check with one that follows the #76 contract.
function usePlans(planFor) {
  const planOf = (user) => {
    const key = planFor(user);
    if (!PLANS[key]) throw new Error(`usePlans: unknown plan "${key}"`);
    return key;
  };
  const fake = {
    getPlan: async (user) => planOf(user),
    checkPlanLimit: async (user, key, used = 0) => {
      const plan = planOf(user);
      const limit = PLANS[plan].limits[key];
      if (limit === undefined) throw new Error(`checkPlanLimit: unknown limit "${key}"`);
      return { allowed: used < limit, limit, used, plan };
    },
    hasBenefit: async (user, key) => PLANS[planOf(user)].benefits.includes(key)
  };
  planCheck.sharedPlanLimits = () => fake;
  return fake;
}

function restorePlans() {
  planCheck.sharedPlanLimits = original;
}

module.exports = { PLANS, usePlans, restorePlans };
