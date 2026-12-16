const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const Contribution = require("../models/Contribution");
const Notification = require("../models/Notification");
const eventRoutes = require("../routes/api/eventRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const { confirmContributionPayment } = require("../utils/contributionPayments");

// #97: a cash contribution paid through the shared checkout (#78) is recorded once, even when the
// gateway repeats its callback. No gateway is called here: the checkout's "paid" step is simulated
// by calling confirmContributionPayment directly, as #78 will after validating the payment.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/events", eventRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f200000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f200000000000000000002", name: "Other Host", role: "host", status: "active" };
const DAY = 24 * 60 * 60 * 1000;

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

let event;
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
const pay = (contribution, tranId = "SBX-0001", amountBdt = 15000) =>
  confirmContributionPayment({ contributionId: contribution._id, tranId, amountBdt });

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_contribution_payments_test" });
  await Contribution.init(); // the unique indexes must exist before the duplicate tests run
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Event.deleteMany({}), Contribution.deleteMany({}), Notification.deleteMany({})]);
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

describe("confirmContributionPayment: the checkout's paid step for contributions", () => {
  test("marks the pledge received with the paid amount, kept apart from the pledge", async () => {
    const c = await pledge();
    const { contribution, alreadyConfirmed } = await pay(c, "SBX-0001", 12000);
    assert.equal(alreadyConfirmed, false);
    assert.equal(contribution.status, "received");
    assert.equal(contribution.pledgedAmount, 15000, "the pledge is never overwritten");
    assert.equal(contribution.receivedAmount, 12000);
    assert.equal(contribution.paymentMethod, "sandbox_checkout");
    assert.equal(contribution.paymentTranId, "SBX-0001");
    assert.ok(contribution.receivedAt instanceof Date);
  });

  test("a repeated callback for the same payment changes nothing and counts the money once", async () => {
    const c = await pledge();
    const first = await pay(c);
    const again = await pay(c);
    const third = await pay(c);
    assert.equal(again.alreadyConfirmed, true);
    assert.equal(third.alreadyConfirmed, true);
    assert.equal(String(again.contribution.receivedAt), String(first.contribution.receivedAt));
    assert.equal(await Contribution.countDocuments({ status: "received" }), 1);

    const balances = await api("GET", `/api/events/${event._id}/balances`);
    assert.equal(balances.status, 200);
    assert.equal(balances.body.data.contributionsReceived, 15000);
    const list = await api("GET", `/api/events/${event._id}/contributions`);
    assert.deepEqual(list.body.summary.money, { pledgedNotYetReceived: 0, received: 15000 });
    assert.equal(await Notification.countDocuments({ user: HOST._id }), 1, "the host is told once");
  });

  test("callbacks arriving at the same moment record the payment once", async () => {
    const c = await pledge();
    const results = await Promise.all([pay(c), pay(c), pay(c)]);
    assert.equal(results.filter((r) => !r.alreadyConfirmed).length, 1);
    const saved = await Contribution.findById(c._id);
    assert.equal(saved.status, "received");
    assert.equal(saved.receivedAmount, 15000);
    assert.equal(await Notification.countDocuments({ user: HOST._id }), 1);
  });

  test("one payment can't confirm two contributions", async () => {
    const a = await pledge();
    const b = await pledge({ contributorName: "Jamal Hossain", pledgedAmount: 5000 });
    await pay(a, "SBX-0042");
    await assert.rejects(pay(b, "SBX-0042", 5000), { code: "PAYMENT_ALREADY_USED" });
    assert.equal((await Contribution.findById(b._id)).status, "pledged");
  });

  test("a different payment for an already received or cancelled pledge is refused, not recorded", async () => {
    const received = await pledge();
    await pay(received, "SBX-0001");
    await assert.rejects(pay(received, "SBX-0002"), { code: "CONTRIBUTION_NOT_OPEN" });
    assert.equal((await Contribution.findById(received._id)).paymentTranId, "SBX-0001");

    const cancelled = await pledge({ contributorName: "Rumana Akter", status: "cancelled", cancellationReason: "Changed plans" });
    await assert.rejects(pay(cancelled, "SBX-0003"), { code: "CONTRIBUTION_NOT_OPEN" });
    assert.equal((await Contribution.findById(cancelled._id)).receivedAmount, null);
  });

  test("refuses bad input: in-kind, unknown contribution, missing payment id or amount", async () => {
    const goods = await pledge({ kind: "in_kind", pledgedAmount: null, itemDescription: "20 kg rice" });
    await assert.rejects(pay(goods), { code: "NOT_A_MONEY_CONTRIBUTION" });
    await assert.rejects(
      confirmContributionPayment({ contributionId: "64f2000000000000000000ff", tranId: "SBX-1", amountBdt: 10 }),
      { code: "CONTRIBUTION_NOT_FOUND" }
    );
    await assert.rejects(confirmContributionPayment({ contributionId: "nope", tranId: "SBX-1", amountBdt: 10 }), { code: "CONTRIBUTION_NOT_FOUND" });
    const c = await pledge({ contributorName: "Nabila Rahman" });
    await assert.rejects(confirmContributionPayment({ contributionId: c._id, amountBdt: 10 }), { code: "VALIDATION_ERROR" });
    await assert.rejects(confirmContributionPayment({ contributionId: c._id, tranId: "SBX-1", amountBdt: 0 }), { code: "VALIDATION_ERROR" });
    await assert.rejects(confirmContributionPayment({ contributionId: c._id, tranId: "SBX-1", amountBdt: "15000" }), { code: "VALIDATION_ERROR" });
    assert.equal((await Contribution.findById(c._id)).status, "pledged");
  });
});

describe("marking a pledge received by hand", () => {
  test("the host can't claim a payment came through the checkout", async () => {
    const c = await pledge();
    const res = await api("PATCH", `/api/events/${event._id}/contributions/${c._id}`, {
      status: "received", receivedAmount: 15000, paymentMethod: "sandbox_checkout"
    });
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /confirmed by the checkout/);
    assert.equal((await Contribution.findById(c._id)).status, "pledged");

    const byHand = await api("PATCH", `/api/events/${event._id}/contributions/${c._id}`, {
      status: "received", receivedAmount: 15000, paymentMethod: "mobile_banking"
    });
    assert.equal(byHand.status, 200);
    assert.equal(byHand.body.data.paymentTranId, null);
  });

  test("a pledge already paid online can't be received again by hand", async () => {
    const c = await pledge();
    await pay(c);
    const res = await api("PATCH", `/api/events/${event._id}/contributions/${c._id}`, {
      status: "received", receivedAmount: 15000, paymentMethod: "cash"
    });
    assert.equal(code(res), "INVALID_TRANSITION");
  });

  test("only the event's owner sees or changes its contributions", async () => {
    const c = await pledge();
    for (const [method, path, body] of [
      ["GET", `/api/events/${event._id}/contributions`],
      ["GET", `/api/events/${event._id}/balances`],
      ["POST", `/api/events/${event._id}/contributions`, { contributorName: "Sneaky", contributorType: "guest", kind: "cash", amount: 1 }],
      ["PATCH", `/api/events/${event._id}/contributions/${c._id}`, { status: "cancelled", reason: "no" }]
    ]) {
      const res = await api(method, path, body, OTHER_HOST);
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal(code(res), "EVENT_NOT_FOUND");
    }
    assert.equal(await Contribution.countDocuments(), 1);
    assert.equal((await Contribution.findById(c._id)).status, "pledged");
  });
});
