const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Event = require("../models/Event");
const Payment = require("../models/Payment");
const Subscription = require("../models/Subscription");
const PlanPurchase = require("../models/PlanPurchase");
const AiRequest = require("../models/AiRequest");
const ExchangeRate = require("../models/ExchangeRate");
const ExchangeRateHistory = require("../models/ExchangeRateHistory");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const sslcommerz = require("../utils/sslcommerz");
const exchangeRate = require("../utils/exchangeRate");
const { decidePlanChange, applyPlanPurchase } = require("../utils/subscriptionPayments");

// #80 Buying a plan. SSLCOMMERZ is never called: sslcommerz.request is replaced. The validation
// API answers VALID for the payment named in val_id ("VAL-<tranId>") unless a test says otherwise.
const PASSWORD = "password123";
const DAY_MS = 24 * 60 * 60 * 1000;
const PERIOD_MS = 30 * DAY_MS;
const ENV_KEYS = ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "SSLCOMMERZ_BASE_URL", "BACKEND_URL", "CLIENT_URL", "USD_TO_BDT_RATE", "NODE_ENV", "TELEGRAM_BOT_TOKEN"];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realRequest = sslcommerz.request;

let mongod;
let server;
let base;
const users = {};
const cookies = {};
let validationStatus;

// Logs in and returns the session cookie value.
async function login(email) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD })
  });
  assert.equal(res.status, 200, `login as ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

// Calls the JSON API as `who` (a key of cookies, or null for logged out).
async function call(method, path, who, body) {
  const headers = {};
  if (who) headers.Cookie = `${COOKIE_NAME}=${cookies[who]}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

// Posts a gateway callback (success, fail, cancel or ipn) like SSLCOMMERZ does.
function gateway(kind, tranId) {
  return fetch(`${base}/api/payments/sslcommerz/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ tran_id: tranId, val_id: `VAL-${tranId}`, status: "VALID" }).toString(),
    redirect: "manual"
  });
}

// Starts a checkout for `plan` as `who` and returns its tranId.
async function startCheckout(plan, who = "host") {
  const res = await call("POST", "/api/subscriptions/checkout", who, { plan });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.tranId;
}

// Buys `plan` for the host: checkout, then a confirmed success callback. Returns the payment.
async function buy(plan, who = "host") {
  const tranId = await startCheckout(plan, who);
  await gateway("success", tranId);
  return Payment.findOne({ tranId }).lean();
}

// The host's subscriptions that count at `at`.
const runningAt = (userId, at = new Date()) => Subscription.find({ user: userId, status: "active", startsAt: { $lte: at }, endsAt: { $gt: at } }).lean();
const near = (a, b, ms = 5000) => Math.abs(new Date(a) - new Date(b)) < ms;

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN", "USD_TO_BDT_RATE"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_subscription_checkout_test" });
  await PlanPurchase.syncIndexes();
  const passwordHash = await hashPassword(PASSWORD);
  for (const [key, role] of Object.entries({ host: "host", otherHost: "host", vendor: "vendor", admin: "admin" })) {
    users[key] = await User.create({ name: `Plan ${key}`, email: `${key.toLowerCase()}@plans.example.com`, passwordHash, role, status: "active" });
  }
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  for (const key of Object.keys(users)) cookies[key] = await login(users[key].email);
});

after(async () => {
  sslcommerz.request = realRequest;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Payment, Subscription, PlanPurchase, AiRequest, Event, ExchangeRate, ExchangeRateHistory].map((M) => M.deleteMany({})));
  await exchangeRate.setRate({ rate: 120, adminId: users.admin._id });
  Object.assign(process.env, { SSLCOMMERZ_STORE_ID: "teststore", SSLCOMMERZ_STORE_PASSWORD: "teststore@ssl", BACKEND_URL: "http://localhost:1024", CLIENT_URL: "http://localhost:5173" });
  delete process.env.SSLCOMMERZ_BASE_URL;
  validationStatus = "VALID";
  sslcommerz.request = async (url) => {
    if (!url.includes("/validator/")) {
      return { status: "SUCCESS", sessionkey: "SESSION", GatewayPageURL: "https://sandbox.sslcommerz.com/EasyCheckOut/test" };
    }
    const tranId = new URL(url).searchParams.get("val_id").replace(/^VAL-/, "");
    const payment = await Payment.findOne({ tranId }).lean();
    return {
      status: validationStatus, tran_id: tranId, val_id: `VAL-${tranId}`, currency: "BDT", currency_type: "BDT",
      currency_amount: payment.amountBdt.toFixed(2), amount: payment.amountBdt.toFixed(2), bank_tran_id: "BANK-1", card_type: "VISA"
    };
  };
});

describe("decidePlanChange (the plan rules)", () => {
  const now = new Date("2026-12-18T00:00:00Z");
  const running = (plan, days = 10) => ({ _id: "r", plan, startsAt: new Date(now - 20 * DAY_MS), endsAt: new Date(now.getTime() + days * DAY_MS) });

  test("no running plan starts now for 30 days", () => {
    const d = decidePlanChange({ planKey: "plus", running: null, now });
    assert.equal(d.action, "started");
    assert.deepEqual([d.create.startsAt, d.create.endsAt], [now, new Date(now.getTime() + PERIOD_MS)]);
  });

  test("the same plan moves the end 30 days later", () => {
    const r = running("pro");
    const d = decidePlanChange({ planKey: "pro", running: r, now });
    assert.deepEqual([d.action, d.create, d.extendTo], ["extended", null, new Date(r.endsAt.getTime() + PERIOD_MS)]);
  });

  test("a higher plan starts now and ends the running one", () => {
    const d = decidePlanChange({ planKey: "enterprise", running: running("plus"), now });
    assert.deepEqual([d.action, d.endRunning, d.create.startsAt], ["upgraded", true, now]);
  });

  test("a lower plan waits until the running plan and any queued plan end", () => {
    const r = running("enterprise");
    const queued = { plan: "pro", startsAt: r.endsAt, endsAt: new Date(r.endsAt.getTime() + PERIOD_MS) };
    const d = decidePlanChange({ planKey: "plus", running: r, queue: [queued], now });
    assert.equal(d.action, "downgrade_scheduled");
    assert.deepEqual(d.create.startsAt, queued.endsAt);
    assert.equal(d.endRunning, false);
  });
});

describe("POST /api/subscriptions/checkout", () => {
  test("hosts only: logged out 401, vendor and admin 403", async () => {
    assert.equal((await call("POST", "/api/subscriptions/checkout", null, { plan: "plus" })).status, 401);
    assert.equal((await call("POST", "/api/subscriptions/checkout", "vendor", { plan: "plus" })).status, 403);
    assert.equal((await call("POST", "/api/subscriptions/checkout", "admin", { plan: "plus" })).status, 403);
    assert.equal(await PlanPurchase.countDocuments(), 0);
  });

  test("Starter, unknown or missing plans and browser amounts are refused without a checkout", async () => {
    const cases = [[{ plan: "starter" }, "PLAN_IS_FREE"], [{ plan: "gold" }, "UNKNOWN_PLAN"], [{}, "UNKNOWN_PLAN"], [{ plan: ["plus"] }, "UNKNOWN_PLAN"], [{ plan: "plus", amountBdt: 1 }, "VALIDATION_ERROR"]];
    for (const [body, code] of cases) {
      const res = await call("POST", "/api/subscriptions/checkout", "host", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.error.code, code, JSON.stringify(body));
    }
    assert.equal(await Payment.countDocuments(), 0);
    assert.equal(await PlanPurchase.countDocuments(), 0);
  });

  test("the amount is priceUsd at the current rate, worked out on the server; the payment keeps its rate", async () => {
    const res = await call("POST", "/api/subscriptions/checkout", "host", { plan: "plus" });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.url, "https://sandbox.sslcommerz.com/EasyCheckOut/test");
    assert.deepEqual([res.body.data.amountBdt, res.body.data.rateUsed], [1800, 120]); // 15 USD x 120
    const payment = await Payment.findOne({ tranId: res.body.data.tranId }).lean();
    assert.deepEqual([payment.purpose, payment.amountBdt, payment.rateUsed, payment.status], ["subscription", 1800, 120, "initiated"]);

    await exchangeRate.setRate({ rate: 125, adminId: users.admin._id });
    assert.equal((await Payment.findById(payment._id).lean()).rateUsed, 120, "a later rate change doesn't touch it");
    const next = await call("POST", "/api/subscriptions/checkout", "host", { plan: "pro" });
    assert.deepEqual([next.body.data.amountBdt, next.body.data.rateUsed], [3125, 125]); // 25 USD x 125
  });
});

describe("the paid step", () => {
  test("a new plan starts now for 30 days, only after the backend validated the payment", async () => {
    const tranId = await startCheckout("plus");
    assert.equal(await Subscription.countDocuments(), 0, "nothing before payment");
    await gateway("success", tranId);
    const [sub] = await Subscription.find({ user: users.host._id }).lean();
    assert.equal(sub.plan, "plus");
    assert.ok(near(sub.startsAt, new Date()));
    assert.equal(sub.endsAt - sub.startsAt, PERIOD_MS);
    const purchase = await PlanPurchase.findOne().lean();
    assert.deepEqual([purchase.status, purchase.action, purchase.fromPlan], ["applied", "started", null]);
    assert.equal((await Payment.findOne({ tranId }).lean()).status, "paid");
  });

  test("buying the same plan again extends it by 30 days (one record, one running)", async () => {
    await buy("plus");
    const first = await Subscription.findOne().lean();
    await buy("plus");
    const subs = await Subscription.find().lean();
    assert.equal(subs.length, 1);
    assert.equal(subs[0].endsAt - first.endsAt, PERIOD_MS);
    assert.deepEqual((await PlanPurchase.find().sort({ createdAt: 1 }).lean()).map((p) => p.action), ["started", "extended"]);
  });

  test("an upgrade starts now and ends the old plan, which is kept", async () => {
    await buy("plus");
    await buy("pro");
    const plus = await Subscription.findOne({ plan: "plus" }).lean();
    assert.equal(plus.status, "expired");
    assert.ok(near(plus.endsAt, new Date()));
    const running = await runningAt(users.host._id);
    assert.deepEqual(running.map((s) => s.plan), ["pro"], "exactly one running");
    assert.equal(await Subscription.countDocuments(), 2, "nothing deleted");
  });

  test("a downgrade waits for the current plan to end; the current plan keeps working", async () => {
    await buy("pro");
    await buy("plus");
    const pro = await Subscription.findOne({ plan: "pro" }).lean();
    const plus = await Subscription.findOne({ plan: "plus" }).lean();
    assert.equal(pro.status, "active");
    assert.deepEqual(plus.startsAt, pro.endsAt);
    assert.deepEqual((await runningAt(users.host._id)).map((s) => s.plan), ["pro"]);
    assert.deepEqual((await runningAt(users.host._id, new Date(pro.endsAt.getTime() + 1000))).map((s) => s.plan), ["plus"]);
    assert.equal((await PlanPurchase.findOne({ plan: "plus" }).lean()).action, "downgrade_scheduled");
  });

  test("upgrading while a downgrade is queued moves the queued plan after the new one", async () => {
    await buy("pro");
    await buy("plus"); // queued after pro
    await buy("enterprise");
    const enterprise = await Subscription.findOne({ plan: "enterprise" }).lean();
    const plus = await Subscription.findOne({ plan: "plus" }).lean();
    assert.deepEqual(plus.startsAt, enterprise.endsAt, "no overlap");
    assert.deepEqual((await runningAt(users.host._id)).map((s) => s.plan), ["enterprise"]);
  });

  test("repeated callbacks and IPNs apply the purchase once", async () => {
    const tranId = await startCheckout("plus");
    await gateway("success", tranId);
    await gateway("ipn", tranId);
    await gateway("success", tranId);
    await gateway("ipn", tranId);
    const subs = await Subscription.find().lean();
    assert.equal(subs.length, 1);
    assert.equal(subs[0].endsAt - subs[0].startsAt, PERIOD_MS, "not extended by the repeats");
    assert.equal(await PlanPurchase.countDocuments({ status: "applied" }), 1);
  });

  test("simultaneous callbacks and IPNs apply the purchase once", async () => {
    const tranId = await startCheckout("pro");
    await Promise.all(Array.from({ length: 10 }, (_, i) => gateway(i % 2 ? "ipn" : "success", tranId)));
    const subs = await Subscription.find().lean();
    assert.equal(subs.length, 1);
    assert.equal(subs[0].endsAt - subs[0].startsAt, PERIOD_MS);
  });

  test("two payments of one host confirmed at the same moment never overlap", async () => {
    const [a, b] = [await startCheckout("plus"), await startCheckout("plus")];
    await Promise.all([gateway("success", a), gateway("success", b)]);
    const subs = await Subscription.find().lean();
    assert.equal(subs.length, 1);
    assert.equal(subs[0].endsAt - subs[0].startsAt, 2 * PERIOD_MS, "started, then extended");
  });

  test("one payment can't apply another purchase", async () => {
    await startCheckout("plus");
    const otherTran = await startCheckout("pro");
    const [plusPurchase] = await PlanPurchase.find({ plan: "plus" }).lean();
    const other = await Payment.findOne({ tranId: otherTran }).lean();
    await assert.rejects(applyPlanPurchase({ ...other, refId: plusPurchase._id }), { code: "PAYMENT_MISMATCH" });
    assert.equal(await Subscription.countDocuments(), 0);
  });

  test("a failed paid step keeps the money paid and saves the error for review", async () => {
    const tranId = await startCheckout("plus");
    const create = Subscription.create;
    const errorLog = console.error;
    Subscription.create = async () => { throw new Error("database hiccup"); };
    console.error = () => {};
    try {
      await gateway("success", tranId);
    } finally {
      Subscription.create = create;
      console.error = errorLog;
    }
    const payment = await Payment.findOne({ tranId }).lean();
    assert.equal(payment.status, "paid");
    assert.match(payment.fulfillmentError, /database hiccup/);
    const purchase = await PlanPurchase.findOne().lean();
    assert.deepEqual([purchase.status, purchase.error], ["failed", "database hiccup"]);
    assert.equal(await Subscription.countDocuments(), 0);
  });

  test("an unpaid, failed or not-validated payment changes nothing", async () => {
    await startCheckout("plus"); // never paid
    const failed = await startCheckout("pro");
    await gateway("fail", failed);
    validationStatus = "INVALID_TRANSACTION";
    const invalid = await startCheckout("enterprise");
    await gateway("success", invalid);
    assert.equal(await Subscription.countDocuments(), 0);
    assert.equal(await PlanPurchase.countDocuments({ status: "pending" }), 3);
  });
});

describe("GET /api/subscriptions/me", () => {
  test("shows AI and active-event usage against the current plan", async () => {
    await buy("plus");
    await AiRequest.create([...Array(4)].map(() => ({ user: users.host._id, kind: "budget", ok: true })));
    await AiRequest.create({ user: users.host._id, kind: "budget", ok: false }); // failed: not counted
    const future = new Date(Date.now() + 20 * DAY_MS);
    const event = (fields) => ({
      owner: users.host._id, title: "Plan test", eventType: "wedding", eventDate: future, division: "Dhaka", venue: "Hall",
      guestCount: 10, budget: 1000, organizers: ["Host"], ...fields
    });
    await Event.create([event({}), event({ status: "published" }), event({ status: "cancelled" }), event({ eventDate: new Date(Date.now() - DAY_MS) })]);

    const { status, body } = await call("GET", "/api/subscriptions/me", "host");
    assert.equal(status, 200);
    assert.equal(body.data.plan.key, "plus");
    assert.equal(body.data.usage.aiRequests.used, 4);
    assert.equal(body.data.usage.aiRequests.limit, 30);
    assert.match(body.data.usage.aiRequests.resetsOn, /^\d{4}-\d{2}-\d{2}$/);
    assert.deepEqual(body.data.usage.activeEvents, { used: 2, limit: 3 });
    assert.equal(body.data.scheduled, null);
  });

  test("shows a scheduled downgrade", async () => {
    await buy("pro");
    await buy("plus");
    const { body } = await call("GET", "/api/subscriptions/me", "host");
    assert.equal(body.data.plan.key, "pro");
    assert.equal(body.data.scheduled.plan.key, "plus");
    assert.equal(body.data.scheduled.startsAt, body.data.endsOn);
  });

  test("Starter with no subscription uses Starter's limits", async () => {
    const { body } = await call("GET", "/api/subscriptions/me", "otherHost");
    assert.deepEqual([body.data.status, body.data.usage.aiRequests.limit, body.data.usage.activeEvents.limit], ["free", 10, 1]);
  });
});
