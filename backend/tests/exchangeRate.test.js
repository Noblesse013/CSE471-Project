const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Payment = require("../models/Payment");
const ExchangeRate = require("../models/ExchangeRate");
const ExchangeRateHistory = require("../models/ExchangeRateHistory");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const sslcommerz = require("../utils/sslcommerz");
const checkout = require("../utils/checkout");
const exchangeRate = require("../utils/exchangeRate");

// #77: the USD -> BDT rate an admin sets. The payment gateway is never called: sslcommerz.request
// is replaced, like in checkout.test.js.
const PASSWORD = "password123";
const ENV_KEYS = ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "SSLCOMMERZ_BASE_URL", "BACKEND_URL", "USD_TO_BDT_RATE"];
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realRequest = sslcommerz.request;

let mongod;
let server;
let base;
let admin;
let host;
let cookies;

async function login(email) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD })
  });
  assert.equal(res.status, 200, `login as ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

async function call(path, { method = "GET", body, cookie, raw } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = `${COOKIE_NAME}=${cookie}`;
  if (body !== undefined || raw !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: raw !== undefined ? raw : body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}
const putRate = (body, cookie = cookies.admin) => call("/api/admin/exchange-rate", { method: "PUT", body, cookie });

before(async () => {
  delete process.env.NODE_ENV;
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_exchange_rate_test" });
  const passwordHash = await hashPassword(PASSWORD);
  admin = await User.create({ name: "Rate Admin", email: "rate.admin@example.com", passwordHash, role: "admin" });
  host = await User.create({ name: "Rate Host", email: "rate.host@example.com", passwordHash, role: "host" });

  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  cookies = { admin: await login(admin.email), host: await login(host.email) };

  if (!checkout.purposeOf("subscription")) {
    checkout.registerPurpose("subscription", { onPaid: async () => {}, returnPath: () => "/" });
  }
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
  // Test cleanup only: the app itself never deletes history rows.
  await Promise.all([ExchangeRate.deleteMany({}), ExchangeRateHistory.deleteMany({}), Payment.deleteMany({})]);
  delete process.env.USD_TO_BDT_RATE;
  delete process.env.SSLCOMMERZ_BASE_URL;
  Object.assign(process.env, { SSLCOMMERZ_STORE_ID: "teststore", SSLCOMMERZ_STORE_PASSWORD: "teststore@ssl", BACKEND_URL: "http://localhost:1024" });
  sslcommerz.request = async () => ({ status: "SUCCESS", sessionkey: "SESSION123", GatewayPageURL: "https://sandbox.sslcommerz.com/EasyCheckOut/abc" });
});

describe("GET /api/exchange-rate", () => {
  test("is public and falls back to the default rate until an admin sets one", async () => {
    const { status, body } = await call("/api/exchange-rate");
    assert.equal(status, 200);
    assert.deepEqual(body.data, { base: "USD", quote: "BDT", rate: exchangeRate.DEFAULT_RATE, source: "default", updatedAt: null });
  });

  test("uses USD_TO_BDT_RATE as the default when it is valid, else the built-in default", async () => {
    process.env.USD_TO_BDT_RATE = "118.25";
    assert.equal(await exchangeRate.getCurrentRate(), 118.25);
    process.env.USD_TO_BDT_RATE = "not-a-number";
    const warn = console.warn;
    console.warn = () => {};
    try {
      assert.equal(await exchangeRate.getCurrentRate(), exchangeRate.DEFAULT_RATE);
    } finally {
      console.warn = warn;
    }
  });

  test("shows the admin's rate and when it changed", async () => {
    await putRate({ rate: 121.5 });
    const { body } = await call("/api/exchange-rate");
    assert.equal(body.data.rate, 121.5);
    assert.equal(body.data.source, "admin");
    assert.ok(!Number.isNaN(Date.parse(body.data.updatedAt)));
  });
});

describe("PUT /api/admin/exchange-rate", () => {
  test("admins only: logged out 401, non-admin 403, admin 200", async () => {
    assert.equal((await putRate({ rate: 120 }, null)).status, 401);
    assert.equal((await putRate({ rate: 120 }, cookies.host)).status, 403);
    const ok = await putRate({ rate: 120 });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.rate, 120);
    assert.equal(await exchangeRate.getCurrentRate(), 120);
    assert.equal(await ExchangeRateHistory.countDocuments(), 1, "refused requests write no history");
  });

  test("rejects zero, negative, non-number, missing and out-of-range rates", async () => {
    const bad = [
      { rate: 0 }, { rate: -5 }, { rate: "122" }, { rate: "abc" }, { rate: null }, {}, { rate: true },
      { rate: [122] }, { rate: { value: 122 } }, { rate: 0.5 }, { rate: 1e9 }, { rate: 122.12345 }
    ];
    for (const body of bad) {
      const res = await putRate(body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.error.code, "VALIDATION_ERROR", JSON.stringify(body));
    }
    // NaN / Infinity can't be sent as JSON; the helper refuses them too.
    for (const value of [Number.NaN, Number.POSITIVE_INFINITY]) {
      await assert.rejects(exchangeRate.setRate({ rate: value, adminId: admin._id }), { code: "VALIDATION_ERROR" });
    }
    const malformed = await call("/api/admin/exchange-rate", { method: "PUT", raw: "{bad json", cookie: cookies.admin });
    assert.equal(malformed.status, 400);
    assert.equal(await ExchangeRate.countDocuments(), 0);
    assert.equal(await ExchangeRateHistory.countDocuments(), 0);
  });

  test("accepts up to 4 decimals", async () => {
    assert.equal((await putRate({ rate: 122.1234 })).status, 200);
    assert.equal(await exchangeRate.getCurrentRate(), 122.1234);
  });

  test("writes a history row with the old rate, new rate, admin and time", async () => {
    const before = Date.now();
    const first = await putRate({ rate: 120 });
    assert.equal(first.body.data.change.oldRate, exchangeRate.DEFAULT_RATE);
    assert.equal(first.body.data.change.oldSource, "default");
    assert.equal(first.body.data.change.newRate, 120);
    assert.equal(first.body.data.change.admin.name, "Rate Admin");

    await putRate({ rate: 125.75 });
    const rows = await ExchangeRateHistory.find().sort({ changedAt: 1, _id: 1 }).lean();
    assert.equal(rows.length, 2);
    assert.equal(rows[1].oldRate, 120);
    assert.equal(rows[1].newRate, 125.75);
    assert.equal(rows[1].oldSource, "admin");
    assert.equal(String(rows[1].admin), String(admin._id));
    assert.ok(rows[1].changedAt.getTime() >= before && rows[1].changedAt.getTime() <= Date.now());
    assert.equal(await ExchangeRate.countDocuments(), 1, "one current rate");
  });
});

describe("GET /api/admin/exchange-rate/history", () => {
  test("admins only, newest first, with the admin's name", async () => {
    await putRate({ rate: 120 });
    await putRate({ rate: 121 });
    assert.equal((await call("/api/admin/exchange-rate/history")).status, 401);
    assert.equal((await call("/api/admin/exchange-rate/history", { cookie: cookies.host })).status, 403);
    const { status, body } = await call("/api/admin/exchange-rate/history?limit=5", { cookie: cookies.admin });
    assert.equal(status, 200);
    assert.deepEqual(body.data.map((r) => [r.oldRate, r.newRate]), [[120, 121], [exchangeRate.DEFAULT_RATE, 120]]);
    assert.equal(body.data[0].admin.name, "Rate Admin");
    assert.equal(body.data[0].admin.email, undefined, "no emails in the history");
  });
});

describe("checkout with the admin's rate (#78)", () => {
  const startPlanCheckout = async (priceUsd) => {
    const { amountBdt, rateUsed } = await exchangeRate.usdToBdt(priceUsd);
    const { payment } = await checkout.startCheckout({
      user: host, purpose: "subscription", refId: new mongoose.Types.ObjectId(), amountBdt, rateUsed, productName: "Plan"
    });
    return payment;
  };

  test("usdToBdt converts with the current rate, rounded to paisa", async () => {
    await putRate({ rate: 121.3333 });
    assert.deepEqual(await exchangeRate.usdToBdt(5), { amountBdt: 606.67, rateUsed: 121.3333 });
    await assert.rejects(exchangeRate.usdToBdt("5"));
  });

  test("old payments keep their saved rate; a new checkout uses the new rate", async () => {
    await putRate({ rate: 120 });
    const oldPayment = await startPlanCheckout(5);
    assert.equal(oldPayment.rateUsed, 120);
    assert.equal(oldPayment.amountBdt, 600);

    await putRate({ rate: 125 });
    const saved = await Payment.findById(oldPayment._id).lean();
    assert.equal(saved.rateUsed, 120, "the old payment's rate is unchanged");
    assert.equal(saved.amountBdt, 600, "the old payment's amount is unchanged");

    const newPayment = await startPlanCheckout(5);
    assert.equal(newPayment.rateUsed, 125);
    assert.equal(newPayment.amountBdt, 625);
  });
});
