const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Payment = require("../models/Payment");
const paymentRoutes = require("../routes/api/paymentRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const sslcommerz = require("../utils/sslcommerz");
const checkout = require("../utils/checkout");

// #78: the shared SSLCOMMERZ sandbox checkout. The gateway is never called: sslcommerz.request is
// replaced in every test.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/payments", paymentRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64fa00000000000000000001", name: "Demo Host", email: "host@example.com", role: "host" };
const OTHER = { _id: "64fa00000000000000000002", name: "Other", email: "other@example.com", role: "host" };
const REF = new mongoose.Types.ObjectId();
const ENV_KEYS = ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "SSLCOMMERZ_BASE_URL", "BACKEND_URL", "CLIENT_URL"];

let mongod;
let server;
let base;
let calls;
let gatewayAnswer;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realRequest = sslcommerz.request;

async function post(path, form, user) {
  const headers = { "Content-Type": "application/x-www-form-urlencoded" };
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method: "POST", headers, body: new URLSearchParams(form).toString(), redirect: "manual" });
  return { status: res.status, location: res.headers.get("location"), body: await res.json().catch(() => undefined) };
}
async function get(path, user = HOST) {
  const headers = user ? { "X-Test-User": JSON.stringify(user) } : {};
  const res = await fetch(base + path, { headers });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}
const start = (fields = {}) => checkout.startCheckout({ user: HOST, purpose: "subscription", refId: REF, amountBdt: 250, productName: "Plus plan", ...fields });

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_checkout_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  checkout.registerPurpose("subscription", { onPaid: async () => {}, returnPath: () => "/plans" });
});

after(async () => {
  sslcommerz.request = realRequest;
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Payment.deleteMany({});
  Object.assign(process.env, {
    SSLCOMMERZ_STORE_ID: "teststore",
    SSLCOMMERZ_STORE_PASSWORD: "teststore@ssl",
    BACKEND_URL: "http://localhost:1024",
    CLIENT_URL: "http://localhost:5173,http://127.0.0.1:5173"
  });
  delete process.env.SSLCOMMERZ_BASE_URL;
  calls = [];
  gatewayAnswer = { status: "SUCCESS", sessionkey: "SESSION123", GatewayPageURL: "https://sandbox.sslcommerz.com/EasyCheckOut/abc" };
  sslcommerz.request = async (url, options) => {
    // The validation API (#79) is tested in verifyPayments.test.js. Here it can't be reached, so a
    // success callback leaves the payment as it is.
    if (url.includes("/validator/")) throw new Error("validation API not reachable in this test");
    calls.push({ url, ...options });
    if (gatewayAnswer instanceof Error) throw gatewayAnswer;
    return gatewayAnswer;
  };
});

describe("startCheckout", () => {
  test("creates an initiated payment and opens the sandbox payment page", async () => {
    const { payment, url } = await start();
    assert.equal(url, "https://sandbox.sslcommerz.com/EasyCheckOut/abc");
    assert.equal(payment.status, "initiated");
    assert.equal(payment.amountBdt, 250);
    assert.equal(payment.currency, "BDT");
    assert.equal(payment.rateUsed, null);
    assert.match(payment.tranId, /^UTS-[A-Z0-9]+-[A-F0-9]{12}$/);
    assert.equal((await Payment.findById(payment._id)).gateway.sessionKey, "SESSION123");

    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://sandbox.sslcommerz.com/gwprocess/v4/api.php");
    const form = calls[0].form;
    assert.equal(form.store_id, "teststore");
    assert.equal(form.total_amount, "250.00");
    assert.equal(form.currency, "BDT");
    assert.equal(form.tran_id, payment.tranId);
    assert.equal(form.success_url, "http://localhost:1024/api/payments/sslcommerz/success");
    assert.equal(form.ipn_url, "http://localhost:1024/api/payments/sslcommerz/ipn");
    assert.equal(form.cus_email, "host@example.com");
    assert.equal(form.product_name, "Plus plan");
  });

  test("each payment gets its own tran_id; a USD price keeps the rate it used", async () => {
    const one = await start();
    const two = await start({ amountBdt: 1830, rateUsed: 122 });
    assert.notEqual(one.payment.tranId, two.payment.tranId);
    assert.equal(two.payment.rateUsed, 122);
  });

  test("amounts outside SSLCOMMERZ's range or with more than 2 decimals are refused before anything is stored", async () => {
    await assert.rejects(start({ amountBdt: 9.99 }), { code: "AMOUNT_OUT_OF_RANGE" });
    await assert.rejects(start({ amountBdt: 500001 }), { code: "AMOUNT_OUT_OF_RANGE" });
    await assert.rejects(start({ amountBdt: 10.555 }), { code: "VALIDATION_ERROR" });
    await assert.rejects(start({ amountBdt: "100" }), { code: "VALIDATION_ERROR" });
    assert.equal((await start({ amountBdt: 10.1 })).payment.amountBdt, 10.1);
    assert.equal(await Payment.countDocuments(), 1);
  });

  test("sandbox only: without a store, or with a live gateway URL, it answers 503 and stores nothing", async () => {
    delete process.env.SSLCOMMERZ_STORE_PASSWORD;
    await assert.rejects(start(), { status: 503, code: "PAYMENT_NOT_SET_UP" });
    process.env.SSLCOMMERZ_STORE_PASSWORD = "teststore@ssl";
    process.env.SSLCOMMERZ_BASE_URL = "https://securepay.sslcommerz.com";
    await assert.rejects(start(), { status: 503, code: "PAYMENT_NOT_SET_UP" });
    assert.equal(calls.length, 0);
    assert.equal(await Payment.countDocuments(), 0);
  });

  test("a gateway that refuses or doesn't answer: 502, and the payment is marked failed with the reason", async () => {
    gatewayAnswer = { status: "FAILED", failedreason: "Store Credential Error Or Store is De-active" };
    await assert.rejects(start(), { status: 502, code: "CHECKOUT_UNAVAILABLE" });
    gatewayAnswer = new Error("timeout");
    await assert.rejects(start(), { status: 502, code: "CHECKOUT_UNAVAILABLE" });
    const failed = await Payment.find().sort({ createdAt: 1 });
    assert.deepEqual(failed.map((p) => p.status), ["failed", "failed"]);
    assert.match(failed[0].failureReason, /Store Credential Error/);
  });

  test("a purpose that isn't registered can't start a checkout", async () => {
    await assert.rejects(start({ purpose: "booking_deposit" }), /isn't registered/);
    assert.throws(() => checkout.registerPurpose("lottery", { onPaid: () => {} }), /unknown purpose/);
  });
});

describe("the gateway's callbacks", () => {
  test("success sends the browser to the result page but never marks the payment paid by itself", async () => {
    const { payment } = await start();
    const res = await post("/api/payments/sslcommerz/success", { tran_id: payment.tranId, val_id: "VAL1", status: "VALID", amount: "250.00" });
    assert.equal(res.status, 303);
    assert.equal(res.location, `http://localhost:5173/payment/success?tran=${payment.tranId}`);
    const saved = await Payment.findById(payment._id);
    assert.equal(saved.status, "initiated", "the browser's word alone isn't enough (#79 checks it)");
    assert.equal(saved.paidAt, null);
    assert.equal(saved.gateway.valId, "VAL1");
    assert.deepEqual(saved.callbacks.map((c) => [c.kind, c.status]), [["success", "VALID"]]);
  });

  test("fail and cancel go to their result pages and close the payment", async () => {
    const one = await start();
    const two = await start();
    const failed = await post("/api/payments/sslcommerz/fail", { tran_id: one.payment.tranId, status: "FAILED" });
    assert.equal(failed.location, `http://localhost:5173/payment/failed?tran=${one.payment.tranId}`);
    const cancelled = await post("/api/payments/sslcommerz/cancel", { tran_id: two.payment.tranId, status: "CANCELLED" });
    assert.equal(cancelled.location, `http://localhost:5173/payment/cancelled?tran=${two.payment.tranId}`);
    assert.equal((await Payment.findById(one.payment._id)).status, "failed");
    assert.equal((await Payment.findById(two.payment._id)).status, "cancelled");
  });

  test("a paid payment isn't changed by a later fail or cancel post", async () => {
    const { payment } = await start();
    await Payment.updateOne({ _id: payment._id }, { $set: { status: "paid", paidAt: new Date() } });
    await post("/api/payments/sslcommerz/cancel", { tran_id: payment.tranId });
    await post("/api/payments/sslcommerz/fail", { tran_id: payment.tranId });
    assert.equal((await Payment.findById(payment._id)).status, "paid");
  });

  test("an unknown tran_id lands on the failed page; IPN always answers 200", async () => {
    const res = await post("/api/payments/sslcommerz/success", { tran_id: "UTS-NOPE", val_id: "X" });
    assert.equal(res.location, "http://localhost:5173/payment/failed");
    const ipn = await post("/api/payments/sslcommerz/ipn", { tran_id: "UTS-NOPE", val_id: "X", status: "VALID" });
    assert.equal(ipn.status, 200);
    assert.equal((await post("/api/payments/sslcommerz/refund", { tran_id: "x" })).status, 404);
  });
});

describe("GET /api/payments/:tranId", () => {
  test("the payer sees their payment, without gateway ids; anyone else gets 404, logged out 401", async () => {
    const { payment } = await start();
    const mine = await get(`/api/payments/${payment.tranId}`);
    assert.equal(mine.status, 200);
    assert.deepEqual(Object.keys(mine.body.data).sort(), ["amountBdt", "createdAt", "currency", "failureReason", "paidAt", "purpose", "returnPath", "status", "tranId"]);
    assert.equal(mine.body.data.status, "initiated");
    assert.equal(mine.body.data.returnPath, "/plans");
    assert.equal((await get(`/api/payments/${payment.tranId}`, OTHER)).status, 404);
    assert.equal((await get("/api/payments/UTS-NOPE")).status, 404);
    assert.equal((await get(`/api/payments/${payment.tranId}`, null)).status, 401);
  });
});
