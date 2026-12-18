const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Subscription = require("../models/Subscription");
const planRoutes = require("../routes/api/planRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const plans = require("../utils/plans");

// #75: the one plan table, the Subscription model, GET /api/plans and GET /api/subscriptions/me.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api", planRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f750000000000000000001", name: "Demo Host", role: "host", status: "active" };
const DONOR = { _id: "64f750000000000000000002", name: "Demo Donor", role: "donor", status: "active" };
const DAY = 24 * 60 * 60 * 1000;
const daysFromNow = (n) => new Date(Date.now() + n * DAY);

let mongod;
let server;
let base;

async function get(path, user) {
  const headers = user ? { "X-Test-User": JSON.stringify(user) } : {};
  const res = await fetch(base + path, { headers });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_plans_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(() => Subscription.deleteMany({}));

describe("the plan table", () => {
  test("has the four plans from the requirements, with their prices and limits", () => {
    assert.deepEqual(plans.PLAN_KEYS, ["starter", "plus", "pro", "enterprise"]);
    const table = plans.listPlans().map((p) => [p.name, p.priceUsd, p.limits.activeEvents, p.limits.aiRequestsPerMonth, p.limits.budgetOptionsPerEvent]);
    assert.deepEqual(table, [
      ["Starter", 0, 1, 10, 1],
      ["Plus", 15, 3, 30, 2],
      ["Pro", 25, 5, 60, 5],
      ["Enterprise", 45, 10, 100, 10]
    ]);
  });

  test("every plan has every limit key, and only benefit keys from the list", () => {
    for (const p of plans.listPlans()) {
      assert.deepEqual(Object.keys(p.limits).sort(), [...plans.LIMIT_KEYS].sort(), p.key);
      for (const benefit of p.benefits) assert.ok(plans.BENEFIT_KEYS.includes(benefit), `${p.key}: ${benefit}`);
    }
  });

  test("Starter has no extra benefits; each plan keeps the benefits of the plans below it", () => {
    const { starter, plus, pro, enterprise } = plans.PLANS;
    assert.deepEqual(starter.benefits, []);
    assert.ok(plus.benefits.includes("telegramReminders"));
    assert.ok(plus.benefits.includes("downloadableReports"));
    assert.ok(!plus.benefits.includes("detailedReports"));
    for (const benefit of plus.benefits) assert.ok(pro.benefits.includes(benefit), benefit);
    assert.ok(pro.benefits.includes("detailedReports"));
    assert.ok(!pro.benefits.includes("consolidatedReports"));
    for (const benefit of pro.benefits) assert.ok(enterprise.benefits.includes(benefit), benefit);
    assert.ok(enterprise.benefits.includes("consolidatedReports"));
  });

  test("cannot be changed at run time", () => {
    assert.throws(() => { "use strict"; plans.PLANS.plus.limits.activeEvents = 99; }, TypeError);
    assert.throws(() => { "use strict"; plans.PLANS.plus.benefits.push("everything"); }, TypeError);
    assert.equal(plans.PLANS.plus.limits.activeEvents, 3);
  });

  test("findPlan knows the four keys and nothing else", () => {
    assert.equal(plans.findPlan("pro").name, "Pro");
    assert.equal(plans.findPlan("gold"), null);
    assert.equal(plans.findPlan("toString"), null);
    assert.equal(plans.findPlan(undefined), null);
  });
});

describe("Subscription model", () => {
  test("ends 30 days after it starts unless told otherwise", async () => {
    const startsAt = new Date("2026-12-01T00:00:00Z");
    const sub = await Subscription.create({ user: HOST._id, plan: "plus", startsAt });
    assert.equal(sub.status, "active");
    assert.equal(sub.endsAt.toISOString(), "2026-12-31T00:00:00.000Z");
    assert.equal(sub.payment, null);
  });

  test("only holds paid plans and the two statuses, and must end after it starts", async () => {
    await assert.rejects(Subscription.create({ user: HOST._id, plan: "starter" }), /plan/);
    await assert.rejects(Subscription.create({ user: HOST._id, plan: "gold" }), /plan/);
    await assert.rejects(Subscription.create({ user: HOST._id, plan: "pro", status: "paused" }), /status/);
    await assert.rejects(Subscription.create({ plan: "pro" }), /user/);
    await assert.rejects(
      Subscription.create({ user: HOST._id, plan: "pro", startsAt: daysFromNow(0), endsAt: daysFromNow(-1) }),
      /endsAt must be after startsAt/
    );
  });

  test("currentFor finds the running subscription and ignores ended, expired or future ones", async () => {
    assert.equal(await Subscription.currentFor(HOST._id), null);
    await Subscription.create({ user: HOST._id, plan: "enterprise", startsAt: daysFromNow(-40), endsAt: daysFromNow(-10) });
    await Subscription.create({ user: HOST._id, plan: "enterprise", status: "expired", startsAt: daysFromNow(-5) });
    await Subscription.create({ user: HOST._id, plan: "enterprise", startsAt: daysFromNow(3) });
    assert.equal(await Subscription.currentFor(HOST._id), null);

    await Subscription.create({ user: HOST._id, plan: "pro", startsAt: daysFromNow(-2) });
    assert.equal((await Subscription.currentFor(HOST._id)).plan, "pro");
    assert.equal(await Subscription.currentFor(DONOR._id), null);
    assert.equal(await Subscription.currentFor("not-an-id"), null);
  });

  test("a record whose end date has passed counts as ended even if its status still says active", async () => {
    await Subscription.create({ user: HOST._id, plan: "plus", startsAt: daysFromNow(-31) });
    const stored = await Subscription.findOne({ user: HOST._id });
    assert.equal(stored.status, "active");
    assert.equal(await Subscription.currentFor(HOST._id), null);
  });
});

describe("GET /api/plans", () => {
  test("is public and lists the plans cheapest first", async () => {
    const res = await get("/api/plans");
    assert.equal(res.status, 200);
    assert.equal(res.body.success, true);
    assert.deepEqual(res.body.data.map((p) => p.key), ["starter", "plus", "pro", "enterprise"]);
    const plus = res.body.data[1];
    assert.deepEqual(plus.limits, { activeEvents: 3, aiRequestsPerMonth: 30, budgetOptionsPerEvent: 2 });
    assert.equal(plus.priceUsd, 15);
    assert.ok(plus.features.includes("Telegram reminders"));
  });
});

describe("GET /api/subscriptions/me", () => {
  test("needs a login", async () => {
    const res = await get("/api/subscriptions/me");
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, "AUTH_REQUIRED");
  });

  test("no subscription record means Starter", async () => {
    const res = await get("/api/subscriptions/me", HOST);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.plan.key, "starter");
    assert.equal(res.body.data.status, "free");
    assert.equal(res.body.data.endsOn, null);
    assert.equal(res.body.data.canBuyPlans, true);
  });

  test("shows the current paid plan and the day it ends", async () => {
    const sub = await Subscription.create({ user: HOST._id, plan: "pro", startsAt: daysFromNow(-1) });
    const res = await get("/api/subscriptions/me", HOST);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.plan.key, "pro");
    assert.equal(res.body.data.plan.limits.activeEvents, 5);
    assert.equal(res.body.data.status, "active");
    assert.equal(res.body.data.endsOn, sub.endsAt.toISOString());
  });

  test("an ended plan is back to Starter", async () => {
    await Subscription.create({ user: HOST._id, plan: "plus", startsAt: daysFromNow(-45), endsAt: daysFromNow(-15) });
    const res = await get("/api/subscriptions/me", HOST);
    assert.equal(res.body.data.plan.key, "starter");
    assert.equal(res.body.data.status, "free");
  });

  test("other roles see their plan but can't buy one (decision #91)", async () => {
    const res = await get("/api/subscriptions/me", DONOR);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.plan.key, "starter");
    assert.equal(res.body.data.canBuyPlans, false);
  });
});
