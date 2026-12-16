const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const AiRequest = require("../models/AiRequest");
const eventRoutes = require("../routes/api/eventRoutes");
const aiRoutes = require("../routes/api/aiRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const planCheck = require("../utils/planCheck");
const gemini = require("../utils/gemini");
const { usePlans, restorePlans } = require("./helpers/plans");

// #70: each plan allows a number of active events (Starter 1, Plus 3, Pro 5, Enterprise 10).
// "Active" = draft or published, and the event date hasn't passed. The plan check (#76) is replaced
// with tests/helpers/plans.js, so no plan or subscription code is needed here.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/events", eventRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f300000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f300000000000000000002", name: "Other Host", role: "host", status: "active" };
const DAY = 24 * 60 * 60 * 1000;
const inDays = (n) => new Date(Date.now() + n * DAY);

let mongod;
let server;
let base;

async function api(method, path, body, user = HOST) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}
const code = (res) => res.body && res.body.error && res.body.error.code;

const eventBody = (overrides = {}) => ({
  title: "Graduation Dinner",
  eventType: "community",
  eventDate: inDays(21).toISOString(),
  division: "Dhaka",
  venue: "Gulshan Club, Dhaka",
  guestCount: 50,
  budget: 100000,
  organizers: ["Tareq Sujat"],
  ...overrides
});
const create = (user = HOST, overrides = {}) => api("POST", "/api/events", eventBody(overrides), user);

// An event saved straight to the database, e.g. one made earlier on a bigger plan.
const stored = (fields = {}) => Event.create({
  owner: HOST._id, title: "Stored Event", eventType: "other", eventDate: inDays(30), division: "Dhaka",
  venue: "Banani, Dhaka", guestCount: 20, budget: 5000, organizers: ["Tareq Sujat"], status: "draft", ...fields
});
const noSharedPlanCheck = () => { planCheck.sharedPlanLimits = () => null; };

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_active_events_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  restorePlans();
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  restorePlans();
  await Promise.all([Event.deleteMany({}), AiRequest.deleteMany({})]);
});

describe("until the shared plan check (#76) is merged", () => {
  test("active events aren't capped, so existing hosts can still create events", async () => {
    noSharedPlanCheck();
    for (const title of ["First Party", "Second Party", "Third Party"]) {
      assert.equal((await create(HOST, { title })).status, 201);
    }
    assert.equal(await Event.countDocuments({ owner: HOST._id }), 3);
    const res = await api("GET", "/api/events/active-limit");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, { used: 3, limit: null, plan: "starter", canCreate: true });
  });

  test("planCheck keeps Starter's AI request limit and no benefits", async () => {
    noSharedPlanCheck();
    assert.deepEqual(await planCheck.checkLimit(HOST, "activeEvents", 0), { allowed: true, limit: null, used: 0, plan: "starter" });
    assert.equal((await planCheck.checkLimit(HOST, "activeEvents", 99)).allowed, true);
    assert.equal((await planCheck.checkLimit(HOST, "budgetOptionsPerEvent")).limit, 1);
    assert.equal((await planCheck.checkLimit(HOST, "aiRequestsPerMonth", 10)).allowed, false);
    assert.equal(await planCheck.hasBenefit(HOST, "downloadableReports"), false);
    await assert.rejects(planCheck.checkLimit(HOST, "poems"), /unknown plan limit/);
  });
});

describe("active events follow the plan", () => {
  test("Plus: a 4th active event is refused; cancelling one makes room again", async () => {
    usePlans(() => "plus");
    const made = [];
    for (const title of ["Party One", "Party Two", "Party Three"]) {
      const res = await create(HOST, { title });
      assert.equal(res.status, 201, JSON.stringify(res.body));
      made.push(res.body.data._id);
    }
    const fourth = await create(HOST, { title: "Party Four" });
    assert.equal(code(fourth), "PLAN_LIMIT_REACHED");
    assert.match(fourth.body.error.message, /Plus plan allows 3 active events/);

    const cancel = await api("PATCH", `/api/events/${made[0]}/status`, { status: "cancelled", reason: "Venue closed" });
    assert.equal(cancel.status, 200);
    assert.equal((await create(HOST, { title: "Party Four" })).status, 201);
  });

  test("Pro allows 5 and Enterprise 10", async () => {
    usePlans((user) => (user._id === HOST._id ? "pro" : "enterprise"));
    for (let i = 0; i < 5; i += 1) assert.equal((await create(HOST, { title: `Pro Party ${i}` })).status, 201);
    assert.equal(code(await create(HOST, { title: "Pro Party 6" })), "PLAN_LIMIT_REACHED");
    for (let i = 0; i < 10; i += 1) assert.equal((await create(OTHER_HOST, { title: `Big Party ${i}` })).status, 201);
    assert.equal(code(await create(OTHER_HOST, { title: "Big Party 11" })), "PLAN_LIMIT_REACHED");
  });

  test("completed, cancelled and past events don't count; neither do other hosts' events", async () => {
    usePlans(() => "starter");
    await stored({ status: "completed", eventDate: inDays(-3) });
    await stored({ status: "cancelled", cancellationReason: "Rain" });
    await stored({ status: "published", eventDate: inDays(-1) }); // happened yesterday, not marked completed yet
    await stored({ status: "draft", eventDate: inDays(-10) }); // a draft whose date passed
    await stored({ owner: OTHER_HOST._id });
    const res = await create();
    assert.equal(res.status, 201, JSON.stringify(res.body));
  });

  test("an expired plan: existing events stay readable and editable; only new ones follow Starter", async () => {
    usePlans(() => "starter"); // the Plus plan ended, so the check now says Starter
    const events = await Promise.all([stored(), stored({ title: "Second Stored" }), stored({ title: "Third Stored" })]);
    for (const event of events) {
      assert.equal((await api("GET", `/api/events/${event._id}`)).status, 200);
      const edit = await api("PATCH", `/api/events/${event._id}`, { budget: 7000 });
      assert.equal(edit.status, 200, JSON.stringify(edit.body));
    }
    assert.equal(code(await create()), "PLAN_LIMIT_REACHED");
  });

  test("rescheduling a past event into the future counts as a new active event", async () => {
    usePlans(() => "starter");
    const past = await stored({ eventDate: inDays(-5) });
    const active = (await create()).body.data;
    const res = await api("PATCH", `/api/events/${past._id}`, { eventDate: inDays(14).toISOString() });
    assert.equal(code(res), "PLAN_LIMIT_REACHED");
    assert.ok((await Event.findById(past._id)).eventDate < new Date(), "the date was not changed");

    // Moving the active event itself is fine, it's still one active event.
    assert.equal((await api("PATCH", `/api/events/${active._id}`, { eventDate: inDays(30).toISOString() })).status, 200);

    await api("PATCH", `/api/events/${active._id}/status`, { status: "cancelled", reason: "Moved" });
    assert.equal((await api("PATCH", `/api/events/${past._id}`, { eventDate: inDays(14).toISOString() })).status, 200);
  });

  test("events created at the same moment can't go over the limit", async () => {
    usePlans(() => "plus");
    await stored();
    await stored({ title: "Second Stored" });
    const results = await Promise.all([1, 2, 3, 4].map((n) => create(HOST, { title: `Rush ${n}` })));
    const created = results.filter((r) => r.status === 201).length;
    // Like the AI request count, a tie is settled on the safe side: never over the limit, and a
    // refused event is never kept. (All of them may be refused; the host simply tries again.)
    assert.ok(created <= 1, `created ${created}`);
    assert.ok(results.every((r) => r.status === 201 || code(r) === "PLAN_LIMIT_REACHED"));
    assert.equal(await Event.countDocuments({ owner: HOST._id }), 2 + created);
    if (created === 0) assert.equal((await create(HOST, { title: "Try Again" })).status, 201, "there is room again");
  });
});

describe("GET /api/events/active-limit", () => {
  test("says how many active events the host has and how many the plan allows", async () => {
    usePlans(() => "plus");
    await stored();
    await stored({ title: "Second Stored" });
    await stored({ status: "cancelled", cancellationReason: "Rain" });
    const res = await api("GET", "/api/events/active-limit");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, { used: 2, limit: 3, plan: "plus", canCreate: true });

    await stored({ title: "Third Stored" });
    assert.equal((await api("GET", "/api/events/active-limit")).body.data.canCreate, false);
    assert.equal((await api("GET", "/api/events/active-limit", undefined, OTHER_HOST)).body.data.used, 0);
    assert.equal((await api("GET", "/api/events/active-limit", undefined, null)).status, 401);
    assert.equal((await api("GET", "/api/events/active-limit", undefined, { ...HOST, role: "donor" })).status, 403);
  });
});

describe("AI requests follow the plan too (#68)", () => {
  test("the monthly AI limit comes from the plan check", async () => {
    usePlans((user) => (user._id === HOST._id ? "plus" : "starter"));
    assert.equal((await gemini.aiUsage(HOST)).limit, 30);
    assert.equal((await gemini.aiUsage(OTHER_HOST)).limit, 10);
    noSharedPlanCheck();
    assert.equal((await gemini.aiUsage(HOST)).limit, 10);
  });
});
