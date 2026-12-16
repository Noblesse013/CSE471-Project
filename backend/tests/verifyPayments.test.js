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

// #79: a payment counts only after our server asks SSLCOMMERZ's validation API, and it is marked
// paid exactly once. The gateway is mocked: sslcommerz.request is replaced in every test.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/payments", paymentRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64fb00000000000000000001", name: "Demo Host", email: "host@example.com", role: "host" };
const ENV_KEYS = ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "SSLCOMMERZ_BASE_URL", "BACKEND_URL", "CLIENT_URL"];

let mongod;
let server;
let base;
let validations; // val_ids the validation API was asked about
let validation; // what the validation API answers (or an Error to throw)
let paidSteps; // payments the purpose's "paid" step ran for
let paidStepFails;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realRequest = sslcommerz.request;

async function post(kind, form) {
  const res = await fetch(`${base}/api/payments/sslcommerz/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    redirect: "manual"
  });
  return { status: res.status, location: res.headers.get("location") };
}

async function newPayment(amountBdt = 5000) {
  const { payment } = await checkout.startCheckout({ user: HOST, purpose: "contribution", refId: new mongoose.Types.ObjectId(), amountBdt });
  return payment;
}
const good = (payment, extra = {}) => ({
  status: "VALID",
  tran_id: payment.tranId,
  val_id: "VAL-1",
  amount: payment.amountBdt.toFixed(2),
  currency: "BDT",
  currency_type: "BDT",
  currency_amount: payment.amountBdt.toFixed(2),
  bank_tran_id: "BANK-77",
  card_type: "VISA-Dutch Bangla",
  tran_date: "2026-12-10 23:40:12",
  ...extra
});
const done = (payment) => Payment.findById(payment._id);

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_verify_payments_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  checkout.registerPurpose("contribution", {
    onPaid: async (payment) => {
      paidSteps.push(payment.tranId);
      if (paidStepFails) throw new Error("the pledge was cancelled meanwhile");
    },
    returnPath: () => "/events/1"
  });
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
    SSLCOMMERZ_STORE_ID: "teststore", SSLCOMMERZ_STORE_PASSWORD: "teststore@ssl",
    BACKEND_URL: "http://localhost:1024", CLIENT_URL: "http://localhost:5173"
  });
  delete process.env.SSLCOMMERZ_BASE_URL;
  validations = [];
  validation = null;
  paidSteps = [];
  paidStepFails = false;
  sslcommerz.request = async (url) => {
    if (url.includes("/validator/")) {
      const query = new URL(url).searchParams;
      assert.equal(query.get("store_id"), "teststore");
      validations.push(query.get("val_id"));
      // A little delay, so callbacks arriving together really overlap.
      await new Promise((resolve) => setTimeout(resolve, 20));
      if (validation instanceof Error) throw validation;
      return typeof validation === "function" ? validation() : validation;
    }
    return { status: "SUCCESS", sessionkey: "S", GatewayPageURL: "https://sandbox.sslcommerz.com/EasyCheckOut/x" };
  };
});

describe("a valid payment", () => {
  test("is checked with SSLCOMMERZ, marked paid with the gateway's ids, and its paid step runs", async () => {
    const payment = await newPayment();
    validation = good(payment);
    const res = await post("success", { tran_id: payment.tranId, val_id: "VAL-1", status: "VALID" });
    assert.equal(res.status, 303);
    assert.equal(res.location, `http://localhost:5173/payment/success?tran=${payment.tranId}`);
    assert.deepEqual(validations, ["VAL-1"]);
    const saved = await done(payment);
    assert.equal(saved.status, "paid");
    assert.equal(saved.paidAt.toISOString(), "2026-12-10T17:40:12.000Z"); // 23:40:12 in Dhaka
    assert.equal(saved.gateway.bankTranId, "BANK-77");
    assert.equal(saved.gateway.cardType, "VISA-Dutch Bangla");
    assert.ok(saved.fulfilledAt);
    assert.deepEqual(paidSteps, [payment.tranId]);
  });

  test("success, IPN and a repeated IPN: paid once, the paid step runs once", async () => {
    const payment = await newPayment();
    validation = good(payment);
    await post("success", { tran_id: payment.tranId, val_id: "VAL-1" });
    assert.equal((await post("ipn", { tran_id: payment.tranId, val_id: "VAL-1", status: "VALID" })).status, 200);
    await post("ipn", { tran_id: payment.tranId, val_id: "VAL-1", status: "VALID" });
    assert.equal((await done(payment)).status, "paid");
    assert.deepEqual(paidSteps, [payment.tranId]);
  });

  test("success and IPN arriving at the same moment: only one can mark it paid", async () => {
    const payment = await newPayment();
    validation = good(payment);
    const results = await Promise.all([
      post("success", { tran_id: payment.tranId, val_id: "VAL-1" }),
      post("ipn", { tran_id: payment.tranId, val_id: "VAL-1" }),
      post("ipn", { tran_id: payment.tranId, val_id: "VAL-1" })
    ]);
    assert.equal(results[0].location, `http://localhost:5173/payment/success?tran=${payment.tranId}`);
    assert.equal((await done(payment)).status, "paid");
    assert.deepEqual(paidSteps, [payment.tranId]);
  });

  test("a payment the browser cancelled is still recorded as paid if SSLCOMMERZ confirms the money arrived", async () => {
    const payment = await newPayment();
    await post("cancel", { tran_id: payment.tranId });
    assert.equal((await done(payment)).status, "cancelled");
    validation = good(payment);
    await post("ipn", { tran_id: payment.tranId, val_id: "VAL-1" });
    assert.equal((await done(payment)).status, "paid");
    assert.deepEqual(paidSteps, [payment.tranId]);
  });

  test("if the paid step fails, the money stays paid and the error is kept for review", async () => {
    const payment = await newPayment();
    validation = good(payment);
    paidStepFails = true;
    const res = await post("success", { tran_id: payment.tranId, val_id: "VAL-1" });
    assert.match(res.location, /\/payment\/success/);
    const saved = await done(payment);
    assert.equal(saved.status, "paid");
    assert.equal(saved.fulfilledAt, null);
    assert.equal(saved.fulfillmentError, "the pledge was cancelled meanwhile");
    await post("ipn", { tran_id: payment.tranId, val_id: "VAL-1" });
    assert.equal(paidSteps.length, 1, "not run again by a later callback");
  });
});

describe("anything that doesn't match is marked failed, with the reason", () => {
  const cases = [
    ["a wrong amount", (p) => good(p, { amount: "50.00", currency_amount: "50.00" }), /amount paid \(50\.00\) doesn't match the amount due \(5000\.00\)/],
    ["another payment's tran_id", (p) => good(p, { tran_id: "UTS-SOMEONE-ELSE" }), /different payment/],
    ["another currency", (p) => good(p, { currency: "USD", currency_type: "USD" }), /in USD, not BDT/],
    ["an invalid transaction", () => ({ status: "INVALID_TRANSACTION" }), /invalid_transaction/],
    ["a failed transaction", (p) => good(p, { status: "FAILED" }), /failed/]
  ];
  for (const [name, answer, reason] of cases) {
    test(name, async () => {
      const payment = await newPayment();
      validation = answer(payment);
      // The browser's form claims everything is fine: it isn't trusted.
      const res = await post("success", { tran_id: payment.tranId, val_id: "VAL-1", status: "VALID", amount: "5000.00" });
      assert.equal(res.location, `http://localhost:5173/payment/failed?tran=${payment.tranId}`);
      const saved = await done(payment);
      assert.equal(saved.status, "failed");
      assert.match(saved.failureReason, reason);
      assert.deepEqual(paidSteps, []);
    });
  }

  test("a paid payment isn't turned into failed by a later bad answer", async () => {
    const payment = await newPayment();
    validation = good(payment);
    await post("success", { tran_id: payment.tranId, val_id: "VAL-1" });
    validation = { status: "INVALID_TRANSACTION" };
    await post("ipn", { tran_id: payment.tranId, val_id: "VAL-2" });
    assert.equal((await done(payment)).status, "paid");
  });
});

describe("when SSLCOMMERZ can't be asked", () => {
  test("the browser sees 'confirming', IPN answers 500 so it is retried, and a later IPN settles it", async () => {
    const payment = await newPayment();
    validation = new Error("network down");
    const res = await post("success", { tran_id: payment.tranId, val_id: "VAL-1" });
    assert.equal(res.location, `http://localhost:5173/payment/success?tran=${payment.tranId}`);
    assert.equal((await done(payment)).status, "initiated");
    assert.equal((await post("ipn", { tran_id: payment.tranId, val_id: "VAL-1" })).status, 502);
    assert.equal((await done(payment)).status, "initiated");

    validation = good(payment);
    assert.equal((await post("ipn", { tran_id: payment.tranId, val_id: "VAL-1" })).status, 200);
    assert.equal((await done(payment)).status, "paid");
    assert.deepEqual(paidSteps, [payment.tranId]);
  });

  test("without a val_id nothing is checked or changed", async () => {
    const payment = await newPayment();
    await post("success", { tran_id: payment.tranId, status: "VALID" });
    assert.deepEqual(validations, []);
    assert.equal((await done(payment)).status, "initiated");
  });
});
