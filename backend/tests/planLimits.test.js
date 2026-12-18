const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Subscription = require("../models/Subscription");
const { apiErrorHandler } = require("../middleware/apiErrors");
const { PLANS, PLAN_KEYS, PAID_PLAN_KEYS, LIMIT_KEYS, BENEFIT_KEYS } = require("../utils/plans");
const { getPlan, checkPlanLimit, hasBenefit, planLimitError } = require("../utils/planLimits");
const { hasTelegramReminders, FREE_ROLES } = require("../utils/telegramAccess");

// #76: getPlan, checkPlanLimit, hasBenefit and the one PLAN_LIMIT_REACHED error, for every plan
// and for an expired one. Subscriptions are real records (#75) in an in-memory database.

const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (n) => new Date(Date.now() + n * DAY);
let nextId = 1;
const newUser = (role = "host") => ({ _id: new mongoose.Types.ObjectId().toString(), name: `User ${nextId++}`, role });

// A host on `plan`: Starter has no record, the others get a running subscription.
async function hostOn(plan) {
  const user = newUser("host");
  if (plan !== "starter") await Subscription.create({ user: user._id, plan, startsAt: daysFromNow(-1) });
  return user;
}

let mongod;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_plan_limits_test" });
});

after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(() => Subscription.deleteMany({}));

describe("getPlan", () => {
  test("no subscription is Starter", async () => {
    assert.equal((await getPlan(newUser())).key, "starter");
    assert.equal((await getPlan(null)).key, "starter");
    assert.equal((await getPlan({ role: "host" })).key, "starter");
  });

  for (const key of PAID_PLAN_KEYS) {
    test(`a running ${key} subscription is ${key}`, async () => {
      const plan = await getPlan(await hostOn(key));
      assert.equal(plan, PLANS[key]);
    });
  }

  test("an expired plan counts as Starter", async () => {
    const marked = newUser();
    await Subscription.create({ user: marked._id, plan: "enterprise", status: "expired", startsAt: daysFromNow(-3) });
    assert.equal((await getPlan(marked)).key, "starter");

    const ended = newUser();
    await Subscription.create({ user: ended._id, plan: "enterprise", startsAt: daysFromNow(-31) });
    assert.equal((await getPlan(ended)).key, "starter");
  });

  test("a plan that starts later doesn't count yet, and a renewal takes over when the first one ends", async () => {
    const user = newUser();
    await Subscription.create({ user: user._id, plan: "plus", startsAt: daysFromNow(-25) });
    await Subscription.create({ user: user._id, plan: "pro", startsAt: daysFromNow(5) });
    assert.equal((await getPlan(user)).key, "plus");
    assert.equal((await getPlan(user, daysFromNow(6))).key, "pro");
    assert.equal((await getPlan(user, daysFromNow(40))).key, "starter");
  });

  test("works with a user whose id is under `id` (a plain object from toJSON)", async () => {
    const user = await hostOn("pro");
    assert.equal((await getPlan({ id: user._id, role: "host" })).key, "pro");
  });
});

describe("checkPlanLimit", () => {
  for (const planKey of PLAN_KEYS) {
    test(`${planKey}: each limit from the #75 table, allowed only below it`, async () => {
      const user = await hostOn(planKey);
      for (const key of LIMIT_KEYS) {
        const limit = PLANS[planKey].limits[key];
        assert.deepEqual(await checkPlanLimit(user, key, limit - 1), { allowed: true, limit, used: limit - 1, plan: planKey });
        assert.deepEqual(await checkPlanLimit(user, key, limit), { allowed: false, limit, used: limit, plan: planKey });
      }
    });
  }

  test("the numbers asked for in #75", async () => {
    const rows = [];
    for (const planKey of PLAN_KEYS) {
      const user = await hostOn(planKey);
      rows.push([
        planKey,
        (await checkPlanLimit(user, "activeEvents")).limit,
        (await checkPlanLimit(user, "aiRequestsPerMonth")).limit,
        (await checkPlanLimit(user, "budgetOptionsPerEvent")).limit
      ]);
    }
    assert.deepEqual(rows, [["starter", 1, 10, 1], ["plus", 3, 30, 2], ["pro", 5, 60, 5], ["enterprise", 10, 100, 10]]);
  });

  test("used defaults to 0", async () => {
    assert.deepEqual(await checkPlanLimit(newUser(), "activeEvents"), { allowed: true, limit: 1, used: 0, plan: "starter" });
  });

  test("an expired Enterprise plan gets Starter's limits", async () => {
    const user = newUser();
    await Subscription.create({ user: user._id, plan: "enterprise", startsAt: daysFromNow(-60), endsAt: daysFromNow(-30) });
    assert.deepEqual(await checkPlanLimit(user, "activeEvents", 1), { allowed: false, limit: 1, used: 1, plan: "starter" });
  });

  test("refuses an unknown key or a bad count instead of guessing", async () => {
    await assert.rejects(checkPlanLimit(newUser(), "poems"), /unknown plan limit "poems"/);
    await assert.rejects(checkPlanLimit(newUser(), "toString"), /unknown plan limit/);
    await assert.rejects(checkPlanLimit(newUser(), "activeEvents", -1), TypeError);
    await assert.rejects(checkPlanLimit(newUser(), "activeEvents", "3"), TypeError);
    await assert.rejects(checkPlanLimit(newUser(), "activeEvents", Number.NaN), TypeError);
  });
});

describe("hasBenefit", () => {
  test("follows each plan's benefits, and Starter has none of them", async () => {
    for (const planKey of PLAN_KEYS) {
      const user = await hostOn(planKey);
      for (const key of BENEFIT_KEYS) {
        assert.equal(await hasBenefit(user, key), PLANS[planKey].benefits.includes(key), `${planKey} ${key}`);
      }
    }
  });

  test("reports: Plus downloads, Pro adds detailed, Enterprise adds consolidated", async () => {
    const plus = await hostOn("plus");
    const pro = await hostOn("pro");
    const enterprise = await hostOn("enterprise");
    assert.deepEqual(
      [await hasBenefit(plus, "downloadableReports"), await hasBenefit(plus, "detailedReports")],
      [true, false]
    );
    assert.deepEqual(
      [await hasBenefit(pro, "detailedReports"), await hasBenefit(pro, "consolidatedReports")],
      [true, false]
    );
    assert.equal(await hasBenefit(enterprise, "consolidatedReports"), true);
  });

  test("an expired plan loses its benefits", async () => {
    const user = newUser();
    await Subscription.create({ user: user._id, plan: "pro", status: "expired", startsAt: daysFromNow(-2) });
    assert.equal(await hasBenefit(user, "downloadableReports"), false);
  });

  test("Telegram reminders: free for coordinators, collectors and donors; hosts need Plus or above (#91)", async () => {
    for (const role of ["coordinator", "collector", "donor"]) {
      assert.equal(await hasBenefit(newUser(role), "telegramReminders"), true, role);
      // Free roles get only Telegram for free, not the rest of Plus.
      assert.equal(await hasBenefit(newUser(role), "downloadableReports"), false, role);
    }
    assert.equal(await hasBenefit(await hostOn("starter"), "telegramReminders"), false);
    assert.equal(await hasBenefit(await hostOn("plus"), "telegramReminders"), true);
    assert.equal(await hasBenefit(newUser("vendor"), "telegramReminders"), false);
    assert.equal(await hasBenefit(null, "telegramReminders"), false);
  });

  test("refuses an unknown benefit", async () => {
    await assert.rejects(hasBenefit(newUser(), "goldStar"), /unknown plan benefit "goldStar"/);
  });
});

describe("Telegram access (#86) reads the shared check", () => {
  test("hasTelegramReminders follows hasBenefit", async () => {
    assert.deepEqual([...FREE_ROLES].sort(), ["collector", "coordinator", "donor"]);
    assert.equal(await hasTelegramReminders(newUser("donor")), true);
    assert.equal(await hasTelegramReminders(await hostOn("starter")), false);
    assert.equal(await hasTelegramReminders(await hostOn("pro")), true);
    assert.equal(await hasTelegramReminders(null), false);
  });
});

describe("PLAN_LIMIT_REACHED", () => {
  test("one 403 with the limit, the plan and an upgrade hint", async () => {
    const check = await checkPlanLimit(await hostOn("plus"), "activeEvents", 3);
    const error = planLimitError(check, "active events");
    assert.equal(error.status, 403);
    assert.equal(error.code, "PLAN_LIMIT_REACHED");
    assert.equal(error.message, "Your Plus plan allows 3 active events. Upgrade your plan for more.");
    assert.deepEqual(error.details, { limit: 3, used: 3, plan: "plus", upgradePath: "/plans" });
  });

  test("the hint can be changed", () => {
    const error = planLimitError({ allowed: false, limit: 10, used: 10, plan: "enterprise" }, "active events", { hint: "That's the biggest plan." });
    assert.equal(error.message, "Your Enterprise plan allows 10 active events. That's the biggest plan.");
  });

  test("reaches the browser as JSON with its details", async () => {
    const app = express();
    app.get("/limited", (req, res, next) => next(planLimitError({ allowed: false, limit: 10, used: 10, plan: "starter" }, "AI requests this month")));
    app.use(apiErrorHandler);
    const server = app.listen(0, "127.0.0.1");
    await once(server, "listening");
    try {
      const res = await fetch(`http://127.0.0.1:${server.address().port}/limited`);
      assert.equal(res.status, 403);
      assert.deepEqual(await res.json(), {
        success: false,
        error: {
          code: "PLAN_LIMIT_REACHED",
          message: "Your Starter plan allows 10 AI requests this month. Upgrade your plan for more.",
          details: { limit: 10, used: 10, plan: "starter", upgradePath: "/plans" }
        }
      });
    } finally {
      server.close();
    }
  });
});
