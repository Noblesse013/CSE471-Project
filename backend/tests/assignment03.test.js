const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { IDS, seedAssignment03 } = require("../scripts/seedAssignment03");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const Collector = require("../models/Collector");
const User = require("../models/User");
const { COOKIE_NAME } = require("../middleware/session");
const { hashPassword } = require("../utils/password");

const realFetch = globalThis.fetch;
let mongod;
let server;
let base;

const C = Object.fromEntries(Object.entries(IDS.collectors).map(([k, v]) => [k, String(v)]));
const P = Object.fromEntries(Object.entries(IDS.pickups).map(([k, v]) => [k, String(v)]));
const D = Object.fromEntries(Object.entries(IDS.deliveries).map(([k, v]) => [k, String(v)]));
const MISSING_ID = "0123456789abcdef01234567";

// These routes are admin-only, so the tests log in as an admin (and as a host to check refusals).
const PASSWORD = "a03-test-password";
const sessions = {};
async function loginAs(email) {
  const res = await realFetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD })
  });
  assert.equal(res.status, 200, `login as ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

// `as`: "admin" (default), "host", or null for logged out.
async function api(method, path, body, { raw, as = "admin" } = {}) {
  const hasBody = body !== undefined || raw !== undefined;
  const headers = hasBody ? { "Content-Type": "application/json" } : {};
  if (as) headers.Cookie = `${COOKIE_NAME}=${sessions[as]}`;
  const res = await realFetch(base + path, {
    method,
    headers,
    body: raw !== undefined ? raw : hasBody ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, body: json, contentType: res.headers.get("content-type") || "" };
}

const assign = (pickupId, body) => api("PATCH", `/api/pickups/${pickupId}/assignment`, body);
const setStatus = (pickupId, body) => api("PATCH", `/api/pickups/${pickupId}/status`, body);
const futureIso = () => new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_a03_test" });
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = await hashPassword(PASSWORD);
  await User.create([
    { name: "A03 Admin", email: "a03.admin@test.org", passwordHash, role: "admin", status: "active" },
    { name: "A03 Host", email: "a03.host@test.org", passwordHash, role: "host", status: "active" }
  ]);
  sessions.admin = await loginAs("a03.admin@test.org");
  sessions.host = await loginAs("a03.host@test.org");
});

after(async () => {
  globalThis.fetch = realFetch;
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  globalThis.fetch = realFetch;
  delete process.env.TELEGRAM_BOT_TOKEN;
  await Promise.all([Collector.deleteMany({}), Pickup.deleteMany({}), Delivery.deleteMany({})]);
  await seedAssignment03({ log: () => {} });
});

describe("seed script", () => {
  test("is idempotent and reset restores only seeded records", async () => {
    const counts = async () => [await Collector.countDocuments(), await Pickup.countDocuments(), await Delivery.countDocuments()];
    const first = await counts();
    await seedAssignment03({ log: () => {} });
    assert.deepEqual(await counts(), first);

    const unrelated = await Collector.create({ name: "Teammate Record", phone: "+8801999999999" });
    await assign(P.P01, { collectorId: C.C02 });
    await seedAssignment03({ reset: true, log: () => {} });
    assert.equal((await Pickup.findById(P.P01)).status, "pending");
    assert.equal(await Delivery.countDocuments({ pickup: P.P01 }), 0);
    assert.ok(await Collector.findById(unrelated._id), "unrelated records must survive a reset");
  });
});

describe("errors", () => {
  test("malformed JSON returns a JSON 400", async () => {
    const res = await api("PATCH", `/api/pickups/${P.P01}/assignment`, undefined, { raw: "{\"collectorId\": " });
    assert.equal(res.status, 400);
    assert.equal(res.body.error.code, "MALFORMED_JSON");
  });

  test("unknown /api route returns a JSON 404", async () => {
    const res = await api("GET", "/api/nope");
    assert.equal(res.status, 404);
    assert.match(res.contentType, /application\/json/);
    assert.equal(res.body.success, false);
  });
});

describe("Feature 1: pickups and collectors", () => {
  test("GET /api/pickups lists and filters by status", async () => {
    const res = await api("GET", "/api/pickups?status=pending");
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 2);
    assert.ok(res.body.data.every((p) => p.status === "pending"));

    const bad = await api("GET", "/api/pickups?status=flying");
    assert.equal(bad.status, 400);
  });

  test("GET /api/pickups/:id returns the pickup, 400 for a bad id, 404 when missing", async () => {
    const ok = await api("GET", `/api/pickups/${P.P03}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.pickup.status, "assigned");
    assert.ok(ok.body.data.delivery);
    assert.equal((await api("GET", "/api/pickups/abc")).status, 400);
    assert.equal((await api("GET", `/api/pickups/${MISSING_ID}`)).status, 404);
  });

  test("GET /api/collectors filters eligible collectors", async () => {
    const res = await api("GET", "/api/collectors?eligible=true");
    assert.equal(res.status, 200);
    assert.ok(res.body.data.length > 0);
    assert.ok(res.body.data.every((c) => c.isActive && c.availability === "available"));
    assert.ok(res.body.data.every((c) => c.telegramChatId === undefined));
    assert.equal((await api("GET", "/api/collectors?availability=sleeping")).status, 400);
  });

  test("assignment: success creates one delivery; repeats and ineligible collectors get 409", async () => {
    const ok = await assign(P.P01, { collectorId: C.C02, note: "closest" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.pickup.status, "assigned");
    assert.ok(ok.body.data.delivery._id);

    assert.equal((await assign(P.P01, { collectorId: C.C02 })).status, 409);
    assert.equal(await Delivery.countDocuments({ pickup: P.P01 }), 1);

    const inactive = await assign(P.P02, { collectorId: C.C05 });
    assert.equal(inactive.status, 409);
    assert.equal(inactive.body.error.code, "COLLECTOR_NOT_ELIGIBLE");
    assert.equal((await assign(P.P02, { collectorId: MISSING_ID })).status, 404);
  });

  test("simultaneous assignments: only one succeeds", async () => {
    const results = await Promise.all([assign(P.P01, { collectorId: C.C02 }), assign(P.P01, { collectorId: C.C01 })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const activity = (await Pickup.findById(P.P01)).activity.filter((a) => a.type === "assigned");
    assert.equal(activity.length, 1);
  });

  test("status: follows the allowed order and blocks skips", async () => {
    const skip = await setStatus(P.P03, { status: "delivered" });
    assert.equal(skip.status, 409);
    assert.equal(skip.body.error.code, "INVALID_TRANSITION");

    for (const status of ["collected", "in_transit", "delivered"]) {
      const res = await setStatus(P.P03, { status });
      assert.equal(res.status, 200, status);
    }
    const pickup = await Pickup.findById(P.P03);
    assert.ok(pickup.deliveredAt);
    assert.equal((await setStatus(P.P03, { status: "cancelled", reason: "too late" })).status, 409);
  });

  test("status: cancelling needs a reason; missing status is a 400", async () => {
    assert.equal((await setStatus(P.P02, { status: "cancelled" })).status, 400);
    assert.equal((await setStatus(P.P02, {})).status, 400);
    const ok = await setStatus(P.P02, { status: "cancelled", reason: "Donor cancelled" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.cancellationReason, "Donor cancelled");
  });

  test("delay: recorded without changing status; rejected on finished pickups or past times", async () => {
    const ok = await setStatus(P.P03, { event: "delay", reason: "Heavy traffic", revisedArrivalTime: futureIso() });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.status, "assigned");
    assert.ok(ok.body.data.activity.some((a) => a.type === "delay_reported"));

    assert.equal((await setStatus(P.P03, { event: "delay" })).status, 400);
    assert.equal((await setStatus(P.P03, { event: "delay", reason: "x", revisedArrivalTime: "2000-01-01T00:00:00Z" })).status, 400);
    assert.equal((await setStatus(P.P08, { event: "delay", reason: "Heavy traffic" })).status, 409);
  });

  test("preview: builds text from real data, never sends, 409 when not applicable", async () => {
    const ok = await api("GET", `/api/notifications/preview?pickupId=${P.P03}&type=assignment`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.sent, false);
    assert.match(ok.body.data.text, /Chicken biryani/);

    assert.equal((await api("GET", `/api/notifications/preview?pickupId=${P.P10}&type=delay`)).status, 200);
    assert.equal((await api("GET", `/api/notifications/preview?pickupId=${P.P08}&type=cancellation`)).status, 200);
    assert.equal((await api("GET", `/api/notifications/preview?pickupId=${P.P08}&type=reminder`)).status, 409);
    assert.equal((await api("GET", `/api/notifications/preview?pickupId=${P.P03}&type=sms`)).status, 400);
  });

  test("telegram status: honest about configuration and never calls Telegram unless asked", async () => {
    let calls = 0;
    globalThis.fetch = async () => {
      calls++;
      return { json: async () => ({ ok: true, result: { username: "utshob_bot" } }) };
    };

    let res = await api("GET", "/api/integrations/telegram/status");
    assert.equal(res.body.data.configured, false);
    assert.equal(res.body.data.connected, false);

    process.env.TELEGRAM_BOT_TOKEN = "123456:secret-token-value";
    res = await api("GET", "/api/integrations/telegram/status");
    assert.equal(res.body.data.configured, true);
    assert.equal(res.body.data.connected, false);
    assert.equal(calls, 0);

    res = await api("GET", "/api/integrations/telegram/status?verify=true");
    assert.equal(res.body.data.connected, true);
    assert.equal(calls, 1);
    assert.ok(!JSON.stringify(res.body).includes("secret-token-value"), "token must never be returned");
  });
});

describe("Feature 2: deliveries", () => {
  test("GET /api/deliveries derives deliveryStatus from the pickup and filters it", async () => {
    const res = await api("GET", "/api/deliveries?deliveryStatus=delivered");
    assert.equal(res.status, 200);
    assert.ok(res.body.count > 0);
    assert.ok(res.body.data.every((d) => d.deliveryStatus === "delivered" && d.pickup.status === "delivered"));
    assert.equal((await api("GET", "/api/deliveries?deliveryStatus=flying")).status, 400);
  });

  test("GET /api/deliveries/:id follows the pickup's progress", async () => {
    await setStatus(P.P03, { status: "collected" });
    const res = await api("GET", `/api/deliveries/${D.D03}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.deliveryStatus, "picked_up");
    assert.equal((await api("GET", `/api/deliveries/${MISSING_ID}`)).status, 404);
  });

  test("receipt: only after delivery and only once", async () => {
    const early = await api("POST", `/api/deliveries/${D.D05}/receipt`, { receivedQuantity: 15, receiverName: "Abdul Karim" });
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, "NOT_DELIVERED_YET");

    assert.equal((await api("POST", `/api/deliveries/${D.D06}/receipt`, { receivedQuantity: 0, receiverName: "A K" })).status, 400);

    const ok = await api("POST", `/api/deliveries/${D.D06}/receipt`, { receivedQuantity: 50, receiverName: "Abdul Karim" });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.acceptanceStatus, "accepted");
    assert.equal(ok.body.quantityCheck.matches, true);

    const again = await api("POST", `/api/deliveries/${D.D06}/receipt`, { receivedQuantity: 50, receiverName: "Abdul Karim" });
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "RECEIPT_ALREADY_CONFIRMED");
  });

  test("dispute: after delivery, one open dispute at a time, validated input", async () => {
    const body = { reason: "quality_issue", description: "Several bags were damp." };
    const ok = await api("POST", `/api/deliveries/${D.D07}/disputes`, body);
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.acceptanceStatus, "disputed");

    const again = await api("POST", `/api/deliveries/${D.D09}/disputes`, body);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "DISPUTE_ALREADY_OPEN");

    assert.equal((await api("POST", `/api/deliveries/${D.D05}/disputes`, body)).status, 409);
    assert.equal((await api("POST", `/api/deliveries/${D.D06}/disputes`, { reason: "bad", description: "Several bags were damp." })).status, 400);
    assert.equal((await api("POST", `/api/deliveries/${D.D06}/disputes`, { reason: "spoiled", description: "short" })).status, 400);
  });
});

describe("who can use the pickup and delivery API", () => {
  const ROUTES = [
    ["GET", "/api/pickups"],
    ["GET", `/api/pickups/${MISSING_ID}`],
    ["PATCH", `/api/pickups/${MISSING_ID}/assignment`, {}],
    ["PATCH", `/api/pickups/${MISSING_ID}/status`, {}],
    ["GET", "/api/collectors"],
    ["GET", "/api/notifications/preview"],
    ["GET", "/api/integrations/telegram/status"],
    ["GET", "/api/deliveries"],
    ["GET", `/api/deliveries/${MISSING_ID}`],
    ["POST", `/api/deliveries/${MISSING_ID}/receipt`, {}],
    ["POST", `/api/deliveries/${MISSING_ID}/disputes`, {}]
  ];

  test("logged out: 401 everywhere, so nobody can read collectors' phone numbers", async () => {
    for (const [method, path, body] of ROUTES) {
      assert.equal((await api(method, path, body, { as: null })).status, 401, `${method} ${path}`);
    }
  });

  test("other roles: 403 everywhere", async () => {
    for (const [method, path, body] of ROUTES) {
      assert.equal((await api(method, path, body, { as: "host" })).status, 403, `${method} ${path}`);
    }
  });

  test("an admin can use them", async () => {
    const res = await api("GET", "/api/collectors");
    assert.equal(res.status, 200);
    assert.ok(res.body.data.length > 0);
  });

  test("the guard only covers these routes: the rest of /api still works for everyone allowed", async () => {
    assert.equal((await api("GET", "/api/food-units", undefined, { as: null })).status, 200);
    assert.equal((await api("GET", "/api/notifications", undefined, { as: "host" })).status, 200);
  });
});
