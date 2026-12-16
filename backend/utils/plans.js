// The plans (#75): ONE table with each plan's price and limits. Every other feature reads limits
// and benefits from here through the shared plan check (#76, utils/planLimits.js), never its own copy.
//
// Prices are in USD per month. Payments are charged in BDT at the admin's rate (#77).
// No subscription record means Starter. Who can buy a plan is decision #91: hosts only.
//
// limits:   activeEvents, aiRequestsPerMonth, budgetOptionsPerEvent (a number per plan)
// benefits: what a plan adds on top of Starter. Each plan includes the benefits of the plans below it.
// features: the same thing in words, for the plans page.

const SUBSCRIPTION_DAYS = 30;
const DEFAULT_PLAN = "starter";

const LIMIT_KEYS = Object.freeze(["activeEvents", "aiRequestsPerMonth", "budgetOptionsPerEvent"]);

const PLUS_BENEFITS = ["customSplits", "sponsorshipOffers", "telegramReminders", "downloadableReports"];
const PRO_BENEFITS = [...PLUS_BENEFITS, "sponsorshipFulfilment", "detailedReports"];
const ENTERPRISE_BENEFITS = [...PRO_BENEFITS, "consolidatedReports"];

const BENEFIT_KEYS = Object.freeze([...ENTERPRISE_BENEFITS]);

function plan(key, name, priceUsd, limits, benefits, features) {
  return Object.freeze({
    key,
    name,
    priceUsd,
    limits: Object.freeze(limits),
    benefits: Object.freeze([...benefits]),
    features: Object.freeze([...features])
  });
}

const PLANS = Object.freeze({
  starter: plan(
    "starter", "Starter", 0,
    { activeEvents: 1, aiRequestsPerMonth: 10, budgetOptionsPerEvent: 1 },
    [],
    ["Equal splits", "Basic contributions", "On-screen reports"]
  ),
  plus: plan(
    "plus", "Plus", 15,
    { activeEvents: 3, aiRequestsPerMonth: 30, budgetOptionsPerEvent: 2 },
    PLUS_BENEFITS,
    ["Custom splits", "Sponsorship offers", "Telegram reminders", "Downloadable reports"]
  ),
  pro: plan(
    "pro", "Pro", 25,
    { activeEvents: 5, aiRequestsPerMonth: 60, budgetOptionsPerEvent: 5 },
    PRO_BENEFITS,
    ["Everything in Plus", "Sponsorship fulfilment", "Detailed reports"]
  ),
  enterprise: plan(
    "enterprise", "Enterprise", 45,
    { activeEvents: 10, aiRequestsPerMonth: 100, budgetOptionsPerEvent: 10 },
    ENTERPRISE_BENEFITS,
    ["Everything in Pro", "Consolidated reports"]
  )
});

// Cheapest first, the order the plans page shows them.
const PLAN_KEYS = Object.freeze(["starter", "plus", "pro", "enterprise"]);
// The plans a subscription record can hold. Starter is free and needs no record.
const PAID_PLAN_KEYS = Object.freeze(PLAN_KEYS.filter((key) => PLANS[key].priceUsd > 0));

// The plan for a key, or null for an unknown key.
function findPlan(key) {
  return Object.prototype.hasOwnProperty.call(PLANS, key) ? PLANS[key] : null;
}

// Every plan, cheapest first: what GET /api/plans returns.
function listPlans() {
  return PLAN_KEYS.map((key) => PLANS[key]);
}

module.exports = {
  PLANS,
  PLAN_KEYS,
  PAID_PLAN_KEYS,
  DEFAULT_PLAN,
  LIMIT_KEYS,
  BENEFIT_KEYS,
  SUBSCRIPTION_DAYS,
  findPlan,
  listPlans
};
