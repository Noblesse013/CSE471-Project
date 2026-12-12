const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const Contribution = require("../models/Contribution");
const Payment = require("../models/Payment");
const eventRoutes = require("../routes/api/eventRoutes");
const paymentRoutes = require("../routes/api/paymentRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const sslcommerz = require("../utils/sslcommerz");
const { mockEnabled } = require("../utils/mockGateway");

// The local test payment page (SSLCOMMERZ_MOCK=true): "Pay online" works end to end without the
// SSLCOMMERZ sandbox, through the same callbacks and server-side validation as the real one. It is
// off unless asked for, and never on in production.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/events", eventRoutes);
  app.use("/api/payments", paymentRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f400000000000000000001", name: "Demo Host", email: "host@example.com", role: "host", status: "active" };
const DAY = 24 * 60 * 60 * 1000;
const ENV_KEYS = ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "SSLCOMMERZ_BASE_URL", "SSLCOMMERZ_MOCK", "BACKEND_URL", "CLIENT_URL", "NODE_ENV", "VERCEL"];

let mongod;
let server;
let base;
let event;
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realRequest = sslcommerz.request;

async function pledge(fields = {}) {
  const doc = { event: event._id, contributorName: "Shahana Parvin", contributorType: "family", kind: "cash", pledgedAmount: 15000, status: "pledged", pledgedAt: new Date(), ...fields };
  doc.dedupeKey = Contribution.dedupeKeyFor(doc);
  return Contribution.create(doc);
}
async function startPay(contribution) {
  const res = await fetch(`${base}/api/events/${event._id}/contributions/${contribution._id}/checkout`, {
    method: "POST", headers: { "X-Test-User": JSON.stringify(HOST) }
  });
  return { status: res.status, body: await res.json() };
}
// Follows the mock page's "back to Utshob" form the way the browser's script would.
function readReturnForm(html) {
  const action = html.match(/<form id="back" method="post" action="([^"]+)"/)[1];
  const fields = Object.fromEntries([...html.matchAll(/<input type="hidden" name="([^"]+)" value="([^"]*)">/g)].map((m) => [m[1], m[2]]));
  return { action, fields };
}
async function choose(url, choice) {
  const res = await fetch(`${url}/${choice}`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "" });
  return { status: res.status, html: await res.text() };
}
async function postBack({ action, fields }) {
  const res = await fetch(action, {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString(), redirect: "manual"
  });
  return { status: res.status, location: res.headers.get("location") };
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_mock_gateway_test" });
  await Promise.all([Contribution.init(), Payment.init()]);
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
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
  await Promise.all([Event.deleteMany({}), Contribution.deleteMany({}), Payment.deleteMany({})]);
  for (const k of ENV_KEYS) delete process.env[k];
  Object.assign(process.env, { SSLCOMMERZ_MOCK: "true", BACKEND_URL: base, CLIENT_URL: "http://localhost:5173" });
  // The real gateway must never be called while the mock is on.
  sslcommerz.request = async () => { throw new Error("SSLCOMMERZ was called"); };
  event = await Event.create({
    owner: HOST._id, title: "Graduation Dinner", eventType: "community", eventDate: new Date(Date.now() + 21 * DAY),
    division: "Dhaka", venue: "Gulshan Club, Dhaka", guestCount: 50, budget: 100000, organizers: ["Tareq Sujat"]
  });
});

describe("with SSLCOMMERZ_MOCK=true", () => {
  test("Pay online opens the local page, and choosing Pay marks the pledge received through the normal checks", async () => {
    const c = await pledge();
    const start = await startPay(c);
    assert.equal(start.status, 201, "no store keys are needed");
    const url = start.body.data.url;
    assert.match(url, new RegExp(`^${base}/api/payments/mock-gateway/MOCK-`));

    const pageRes = await fetch(url);
    const html = await pageRes.text();
    assert.equal(pageRes.status, 200);
    assert.match(html, /LOCAL TEST PAYMENT PAGE/);
    assert.match(html, /Pay BDT 15000\.00/);
    assert.match(html, /Contribution from Shahana Parvin to Graduation Dinner/);

    const paid = await choose(url, "pay");
    const back = readReturnForm(paid.html);
    assert.equal(back.action, `${base}/api/payments/sslcommerz/success`);
    assert.match(back.fields.val_id, /^MOCKVAL-/);
    const result = await postBack(back);
    const tranId = start.body.data.payment.tranId;
    assert.equal(result.location, `http://localhost:5173/payment/success?tran=${tranId}`);

    const payment = await Payment.findOne({ tranId });
    assert.equal(payment.status, "paid");
    assert.equal(payment.gateway.cardType, "MOCK-Test payment");
    const received = await Contribution.findById(c._id);
    assert.equal(received.status, "received");
    assert.equal(received.receivedAmount, 15000);
    assert.equal(received.paymentTranId, tranId);
  });

  test("Fail and Cancel leave the pledge open", async () => {
    const c = await pledge();
    const first = (await startPay(c)).body.data;
    const failed = await postBack(readReturnForm((await choose(first.url, "fail")).html));
    assert.match(failed.location, /\/payment\/failed\?tran=/);
    assert.equal((await Payment.findOne({ tranId: first.payment.tranId })).status, "failed");

    const second = (await startPay(c)).body.data;
    const cancelled = await postBack(readReturnForm((await choose(second.url, "cancel")).html));
    assert.match(cancelled.location, /\/payment\/cancelled\?tran=/);
    assert.equal((await Payment.findOne({ tranId: second.payment.tranId })).status, "cancelled");
    assert.equal((await Contribution.findById(c._id)).status, "pledged");
  });

  test("a page can be used once, and a made-up val_id is not a payment", async () => {
    const c = await pledge();
    const { url, payment } = (await startPay(c)).body.data;
    await choose(url, "cancel");
    assert.equal((await fetch(url)).status, 404);
    assert.equal((await choose(url, "pay")).status, 404);

    const forged = await postBack({ action: `${base}/api/payments/sslcommerz/success`, fields: { tran_id: payment.tranId, val_id: "MOCKVAL-MADEUP", status: "VALID" } });
    assert.match(forged.location, /\/payment\/failed/);
    assert.equal((await Contribution.findById(c._id)).status, "pledged");
  });
});

describe("the local page is off unless asked for, and never in production", () => {
  test("off by default: no page, and Pay online needs the real store keys", async () => {
    delete process.env.SSLCOMMERZ_MOCK;
    assert.equal(mockEnabled(), false);
    assert.equal((await fetch(`${base}/api/payments/mock-gateway/MOCK-ANYTHING`)).status, 404);
    const start = await startPay(await pledge());
    assert.equal(start.status, 503);
    assert.equal(start.body.error.code, "PAYMENT_NOT_SET_UP");
  });

  test("ignored when NODE_ENV=production or on Vercel", async () => {
    process.env.NODE_ENV = "production";
    assert.equal(mockEnabled(), false);
    assert.equal((await startPay(await pledge())).body.error.code, "PAYMENT_NOT_SET_UP");
    delete process.env.NODE_ENV;
    process.env.VERCEL = "1";
    assert.equal(mockEnabled(), false);
    assert.equal((await fetch(`${base}/api/payments/mock-gateway/MOCK-ANYTHING`)).status, 404);
  });
});
