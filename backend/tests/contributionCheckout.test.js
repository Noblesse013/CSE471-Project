const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const Contribution = require("../models/Contribution");
const Payment = require("../models/Payment");
const Notification = require("../models/Notification");
const eventRoutes = require("../routes/api/eventRoutes");
const paymentRoutes = require("../routes/api/paymentRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const sslcommerz = require("../utils/sslcommerz");

// #97 "Pay online": the host starts the shared sandbox checkout (#78) for a cash or sponsorship
// pledge, and the pledge becomes received only after the backend validated the payment (#79).
// The gateway is mocked: sslcommerz.request is replaced, so SSLCOMMERZ is never called.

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

const HOST = { _id: "64f300000000000000000001", name: "Demo Host", email: "host@example.com", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f300000000000000000002", name: "Other Host", role: "host", status: "active" };
const DAY = 24 * 60 * 60 * 1000;
const ENV_KEYS = ["SSLCOMMERZ_STORE_ID", "SSLCOMMERZ_STORE_PASSWORD", "SSLCOMMERZ_BASE_URL", "BACKEND_URL", "CLIENT_URL"];

let mongod;
let server;
let base;
let event;
let sessions; // forms sent to the gateway to open a payment page
let validation; // (payment) => what the validation API answers
const savedEnv = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
const realRequest = sslcommerz.request;

async function api(method, path, body, user = HOST) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}
const code = (res) => res.body && res.body.error && res.body.error.code;

async function gateway(kind, form) {
  const res = await fetch(`${base}/api/payments/sslcommerz/${kind}`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    redirect: "manual"
  });
  return { status: res.status, location: res.headers.get("location") };
}

async function pledge(fields = {}) {
  const doc = {
    event: event._id,
    contributorName: "Shahana Parvin",
    contributorType: "family",
    kind: "cash",
    pledgedAmount: 15000,
    status: "pledged",
    pledgedAt: new Date(),
    ...fields
  };
  doc.dedupeKey = Contribution.dedupeKeyFor(doc);
  return Contribution.create(doc);
}
const startPay = (contribution, body, user) =>
  api("POST", `/api/events/${event._id}/contributions/${contribution._id}/checkout`, body, user);

const validAnswer = (payment) => ({
  status: "VALID",
  tran_id: payment.tranId,
  val_id: "VAL-9",
  amount: payment.amountBdt.toFixed(2),
  currency: "BDT",
  currency_type: "BDT",
  currency_amount: payment.amountBdt.toFixed(2),
  bank_tran_id: "BANK-9",
  card_type: "BKASH-BKash",
  tran_date: "2026-12-11 10:00:00"
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_contribution_checkout_test" });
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
  await Promise.all([Event.deleteMany({}), Contribution.deleteMany({}), Payment.deleteMany({}), Notification.deleteMany({})]);
  Object.assign(process.env, {
    SSLCOMMERZ_STORE_ID: "teststore", SSLCOMMERZ_STORE_PASSWORD: "teststore@ssl",
    BACKEND_URL: "http://localhost:1024", CLIENT_URL: "http://localhost:5173"
  });
  delete process.env.SSLCOMMERZ_BASE_URL;
  sessions = [];
  validation = validAnswer;
  sslcommerz.request = async (url, options = {}) => {
    if (url.includes("/validator/")) {
      const tranId = (await Payment.findOne({ "gateway.valId": new URL(url).searchParams.get("val_id") })).tranId;
      return validation(await Payment.findOne({ tranId }));
    }
    sessions.push(options.form);
    return { status: "SUCCESS", sessionkey: "S-1", GatewayPageURL: "https://sandbox.sslcommerz.com/EasyCheckOut/test" };
  };
  event = await Event.create({
    owner: HOST._id,
    title: "Graduation Dinner",
    eventType: "community",
    eventDate: new Date(Date.now() + 21 * DAY),
    division: "Dhaka",
    venue: "Gulshan Club, Dhaka",
    guestCount: 50,
    budget: 100000,
    organizers: ["Tareq Sujat"]
  });
});

describe("starting the checkout for a pledge", () => {
  test("charges the pledged amount from the database and returns the sandbox payment page", async () => {
    const c = await pledge();
    const res = await startPay(c);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.url, "https://sandbox.sslcommerz.com/EasyCheckOut/test");
    assert.equal(res.body.data.payment.status, "initiated");
    assert.equal(res.body.data.payment.amountBdt, 15000);
    assert.equal(res.body.data.payment.returnPath, `/events/${event._id}`);

    const payment = await Payment.findOne({ tranId: res.body.data.payment.tranId });
    assert.equal(payment.purpose, "contribution");
    assert.equal(String(payment.refId), String(c._id));
    assert.equal(String(payment.user), HOST._id);
    assert.equal(sessions.length, 1);
    assert.equal(sessions[0].total_amount, "15000.00");
    assert.match(sessions[0].product_name, /Shahana Parvin.*Graduation Dinner/);
    assert.equal((await Contribution.findById(c._id)).status, "pledged", "nothing is received yet");
  });

  test("the browser can't choose the amount", async () => {
    const c = await pledge();
    const res = await startPay(c, { amount: 10 });
    assert.equal(res.status, 400);
    assert.equal(await Payment.countDocuments(), 0);
  });

  test("only the event's owner can start it", async () => {
    const c = await pledge();
    const res = await startPay(c, undefined, OTHER_HOST);
    assert.equal(res.status, 404);
    assert.equal((await startPay(c, undefined, null)).status, 401);
    assert.equal(await Payment.countDocuments(), 0);
  });

  test("refuses in-kind, received, cancelled and unknown pledges", async () => {
    const goods = await pledge({ kind: "in_kind", pledgedAmount: null, itemDescription: "20 kg rice" });
    assert.equal(code(await startPay(goods)), "NOT_A_MONEY_CONTRIBUTION");
    const received = await pledge({ contributorName: "Rafi", status: "received", receivedAmount: 15000, paymentMethod: "cash" });
    assert.equal(code(await startPay(received)), "CONTRIBUTION_NOT_OPEN");
    const cancelled = await pledge({ contributorName: "Mitu", status: "cancelled" });
    assert.equal((await startPay(cancelled)).status, 409);
    assert.equal((await startPay({ _id: new mongoose.Types.ObjectId() })).status, 404);
    assert.equal(await Payment.countDocuments(), 0);
  });

  test("refuses a cancelled event and amounts the gateway can't take", async () => {
    const small = await pledge({ pledgedAmount: 5 });
    assert.equal(code(await startPay(small)), "AMOUNT_OUT_OF_RANGE");
    await Event.updateOne({ _id: event._id }, { status: "cancelled" });
    const c = await pledge({ contributorName: "Rafi" });
    assert.equal(code(await startPay(c)), "EVENT_CANCELLED");
  });

  test("a sponsorship pledge can be paid online too", async () => {
    const c = await pledge({ contributorName: "Pran Foods", contributorType: "sponsor", kind: "sponsorship", pledgedAmount: 50000 });
    const res = await startPay(c);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.payment.amountBdt, 50000);
  });
});

describe("after SSLCOMMERZ confirms the payment", () => {
  test("the pledge is received once, through the checkout, and the host is told once", async () => {
    const c = await pledge();
    const { tranId } = (await startPay(c)).body.data.payment;

    const back = await gateway("success", { tran_id: tranId, val_id: "VAL-9", status: "VALID" });
    assert.equal(back.location, `http://localhost:5173/payment/success?tran=${tranId}`);
    await gateway("ipn", { tran_id: tranId, val_id: "VAL-9", status: "VALID" });
    await gateway("ipn", { tran_id: tranId, val_id: "VAL-9", status: "VALID" });

    const received = await Contribution.findById(c._id);
    assert.equal(received.status, "received");
    assert.equal(received.receivedAmount, 15000);
    assert.equal(received.pledgedAmount, 15000);
    assert.equal(received.paymentMethod, "sandbox_checkout");
    assert.equal(received.paymentTranId, tranId);
    assert.equal(received.receivedAt.toISOString(), "2026-12-11T04:00:00.000Z");
    const payment = await Payment.findOne({ tranId });
    assert.equal(payment.status, "paid");
    assert.ok(payment.fulfilledAt);
    assert.equal(await Notification.countDocuments({ user: HOST._id }), 1);

    const list = await api("GET", `/api/events/${event._id}/contributions`);
    assert.deepEqual(list.body.summary.money, { pledgedNotYetReceived: 0, received: 15000 });
    const result = await api("GET", `/api/payments/${tranId}`);
    assert.equal(result.body.data.status, "paid");
    assert.equal(result.body.data.returnPath, `/events/${event._id}`);
  });

  test("a payment SSLCOMMERZ doesn't confirm leaves the pledge open", async () => {
    const c = await pledge();
    const { tranId } = (await startPay(c)).body.data.payment;
    validation = (payment) => ({ ...validAnswer(payment), amount: "10.00", currency_amount: "10.00" });
    const back = await gateway("success", { tran_id: tranId, val_id: "VAL-9", status: "VALID", amount: "15000.00" });
    assert.equal(back.location, `http://localhost:5173/payment/failed?tran=${tranId}`);
    assert.equal((await Contribution.findById(c._id)).status, "pledged");
    assert.equal((await Payment.findOne({ tranId })).status, "failed");
  });

  test("a pledge cancelled by hand while it was being paid: the money is kept for review, nothing is received", async () => {
    const c = await pledge();
    const { tranId } = (await startPay(c)).body.data.payment;
    await api("PATCH", `/api/events/${event._id}/contributions/${c._id}`, { status: "cancelled", reason: "Paid in cash instead" });
    await gateway("success", { tran_id: tranId, val_id: "VAL-9" });
    const payment = await Payment.findOne({ tranId });
    assert.equal(payment.status, "paid");
    assert.match(payment.fulfillmentError, /already cancelled/);
    assert.equal((await Contribution.findById(c._id)).status, "cancelled");
  });

  test("two checkouts for the same pledge: only the first paid one is recorded", async () => {
    const c = await pledge();
    const first = (await startPay(c)).body.data.payment.tranId;
    const second = (await startPay(c)).body.data.payment.tranId;
    await gateway("success", { tran_id: first, val_id: "VAL-9" });
    await Payment.updateOne({ tranId: second }, { "gateway.valId": "VAL-10" });
    await gateway("success", { tran_id: second, val_id: "VAL-10" });
    const received = await Contribution.findById(c._id);
    assert.equal(received.paymentTranId, first);
    assert.equal(received.receivedAmount, 15000, "counted once");
    assert.match((await Payment.findOne({ tranId: second })).fulfillmentError, /already received/);
  });
});
