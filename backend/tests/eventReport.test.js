const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const Expense = require("../models/Expense");
const Contribution = require("../models/Contribution");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const User = require("../models/User");
const eventRoutes = require("../routes/api/eventRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const { addQuantity, cell } = require("../utils/eventReport");
const { usePlans, restorePlans } = require("./helpers/plans");

// #100: event reports. Money: expenses, confirmed contributions (never pledges), outstanding
// balances. Food: orphanage acceptance and street distribution kept apart. The plan decides the level.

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

const id = () => new mongoose.Types.ObjectId();
const HOST = { _id: "64f900000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f900000000000000000002", name: "Other Host", role: "host", status: "active" };
const DONOR = { _id: "64f900000000000000000003", name: "Donor", role: "donor", status: "active" };
const ORPHANAGE = id();
const OUTREACH = id();
const DAY = 24 * 60 * 60 * 1000;

let mongod;
let server;
let base;
let plan = "starter";

async function api(method, path, body, user = HOST) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = undefined; }
  return { status: res.status, body: json, text, type: res.headers.get("content-type"), disposition: res.headers.get("content-disposition") };
}
const code = (res) => res.body && res.body.error && res.body.error.code;
const report = async (ev = event, user = HOST) => {
  const res = await api("GET", `/api/events/${ev._id}/report`, undefined, user);
  assert.equal(res.status, 200, res.text);
  return res.body.data;
};

let event;
async function newEvent(owner = HOST, fields = {}) {
  return Event.create({
    owner: owner._id,
    title: "Rafi & Nabila Wedding",
    eventType: "wedding",
    eventDate: new Date(Date.now() + 2 * DAY),
    division: "Dhaka",
    venue: "Gulshan Club, Dhaka",
    guestCount: 150,
    budget: 100000,
    organizers: ["Rafi Ahmed", "Nabila Islam"],
    status: "published",
    ...fields
  });
}

// The money side through the real API, the way a host records it.
async function recordMoney(ev = event) {
  const post = (path, body) => api("POST", `/api/events/${ev._id}${path}`, body);
  assert.equal((await post("/expenses", { title: "Catering", category: "food", amount: 60000, paidBy: "Rafi Ahmed", splitType: "equal" })).status, 201);
  assert.equal((await post("/expenses", { title: "Hall", category: "venue", amount: 20000, paidBy: "Nabila Islam", splitType: "equal" })).status, 201);
  const pledge = async (body) => {
    const res = await post("/contributions", body);
    assert.equal(res.status, 201, res.text);
    return res.body.data;
  };
  const cash = await pledge({ contributorName: "Shahana Parvin", contributorType: "family", kind: "cash", amount: 5000 });
  const sponsor = await pledge({ contributorName: "Dhaka Sweets", contributorType: "sponsor", kind: "sponsorship", amount: 10000 });
  const open = await pledge({ contributorName: "Karim Uncle", contributorType: "family", kind: "cash", amount: 3000 });
  const goods = await pledge({ contributorName: "Monir Hossain", contributorType: "friend", kind: "in_kind", itemDescription: "Sound system", estimatedValue: 2000 });
  const cancelled = await pledge({ contributorName: "Tania", contributorType: "friend", kind: "cash", amount: 1000 });
  const decide = (c, body) => api("PATCH", `/api/events/${ev._id}/contributions/${c._id}`, body);
  assert.equal((await decide(cash, { status: "received", receivedAmount: 5000, paymentMethod: "cash" })).status, 200);
  assert.equal((await decide(sponsor, { status: "received", receivedAmount: 10000, paymentMethod: "bank_transfer" })).status, 200);
  assert.equal((await decide(goods, { status: "received" })).status, 200);
  assert.equal((await decide(cancelled, { status: "cancelled", reason: "Couldn't come" })).status, 200);
  return { cash, sponsor, open, goods, cancelled };
}

// The food side: listing -> reservation -> pickup -> delivery, as Module 2 stores them.
async function foodFor(ev, { coordinator, status, quantity, unit, acceptance, received }) {
  const listing = id();
  await FoodListing.collection.insertOne({
    _id: listing, donor: new mongoose.Types.ObjectId(HOST._id), eventId: ev._id, title: "Leftover food",
    quantity, unit, remainingQuantity: 0, status: "reserved", createdAt: new Date()
  });
  const reservation = id();
  await Reservation.collection.insertOne({ _id: reservation, listing, request: id(), coordinator, quantity, unit, requestQuantity: quantity, status: "completed" });
  const pickup = id();
  await Pickup.collection.insertOne({
    _id: pickup, reservation, coordinator, foodName: "Biryani", quantity, unit, status,
    pickupLocation: "Gulshan", destination: "Somewhere", scheduledPickupTime: new Date(),
    deliveredAt: status === "delivered" ? new Date() : null, active: false
  });
  if (acceptance) {
    await Delivery.collection.insertOne({
      pickup, acceptanceStatus: acceptance, disputes: [],
      receipt: received === undefined ? null : {
        receivedQuantity: received, unit, receiverName: "Ms Rahima", receivedAt: new Date(), notes: "", recordedAt: new Date()
      }
    });
  }
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_event_report_test" });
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
  await Promise.all([Event, Expense, Contribution, FoodListing, Reservation, Pickup, Delivery, User].map((M) => M.deleteMany({})));
  plan = "starter";
  usePlans(() => plan);
  await User.collection.insertMany([
    { _id: ORPHANAGE, name: "Shishu Niketan", email: "orphanage@example.com", role: "coordinator", coordinatorType: "orphanage" },
    { _id: OUTREACH, name: "Street Meals", email: "outreach@example.com", role: "coordinator", coordinatorType: "outreach" }
  ]);
  event = await newEvent();
});

describe("money: expenses, confirmed contributions and outstanding balances", () => {
  test("reconciles the money without counting pledges as received", async () => {
    await recordMoney();
    const { money } = await report();
    assert.equal(money.budget, 100000);
    assert.equal(money.spent, 80000);
    assert.equal(money.byCategory.food, 60000);
    assert.equal(money.byCategory.venue, 20000);
    assert.deepEqual(money.contributions.confirmed, { count: 2, amount: 15000 });
    assert.deepEqual(money.contributions.confirmedInKind, { count: 1, estimatedValue: 2000 });
    assert.deepEqual(money.contributions.openPledges, { count: 1, amount: 3000 });
    assert.deepEqual(money.contributions.cancelled, { count: 1 });
    assert.equal(money.netCost, 65000); // 80,000 spent - 15,000 received; the open 3,000 isn't money in

    // Rafi paid 60,000, Nabila 20,000, each owes half: Nabila owes Rafi 20,000.
    assert.deepEqual(money.settlements, [{ from: "Nabila Islam", to: "Rafi Ahmed", amount: 20000 }]);
    assert.equal(money.outstanding, 20000);
    // The same numbers as GET /:id/balances.
    const balances = await api("GET", `/api/events/${event._id}/balances`);
    assert.deepEqual(money.balances, balances.body.data.balances);
    assert.equal(money.spent, balances.body.data.totalSpent);
    assert.equal(money.contributions.confirmed.amount, balances.body.data.contributionsReceived);

    // Contributors are recognised only for what arrived.
    assert.deepEqual(money.contributors.map((c) => [c.name, c.contributions, c.receivedAmount]), [
      ["Dhaka Sweets", 1, 10000], ["Shahana Parvin", 1, 5000], ["Monir Hossain", 1, 0]
    ]);
    assert.ok(!money.contributors.some((c) => c.name === "Karim Uncle" || c.name === "Tania"));
  });

  test("a confirmed contribution appears once, after a repeated confirmation or an edit", async () => {
    const { cash } = await recordMoney();
    const again = await api("PATCH", `/api/events/${event._id}/contributions/${cash._id}`, { status: "received", receivedAmount: 5000, paymentMethod: "cash" });
    assert.equal(again.status, 409);
    await Contribution.updateOne({ _id: cash._id }, { $set: { note: "Thank you!" } });
    // Two confirmations at the same moment: only one can win.
    const pledge = await api("POST", `/api/events/${event._id}/contributions`, { contributorName: "Rina", contributorType: "friend", kind: "cash", amount: 700 });
    const twice = await Promise.all([1, 2].map(() => api("PATCH", `/api/events/${event._id}/contributions/${pledge.body.data._id}`, {
      status: "received", receivedAmount: 700, paymentMethod: "mobile_banking"
    })));
    assert.deepEqual(twice.map((r) => r.status).sort(), [200, 409]);

    const { money } = await report();
    assert.deepEqual(money.contributions.confirmed, { count: 3, amount: 15700 });
    const shahana = money.contributors.find((c) => c.name === "Shahana Parvin");
    assert.equal(shahana.contributions, 1);
    assert.equal(shahana.receivedAmount, 5000);
  });

  test("an event with nothing recorded gives an empty, consistent report", async () => {
    const { money, food } = await report();
    assert.equal(money.spent, 0);
    assert.equal(money.netCost, 0);
    assert.deepEqual(money.settlements, []);
    assert.deepEqual(food.offered, []);
    assert.equal(food.orphanage.deliveries, 0);
    assert.equal(food.street.deliveries, 0);
  });
});

describe("food outcomes: orphanage acceptance and street distribution stay apart", () => {
  test("each delivery lands in its own category, per unit", async () => {
    await foodFor(event, { coordinator: ORPHANAGE, status: "delivered", quantity: 10, unit: "kg", acceptance: "accepted", received: 9.5 });
    await foodFor(event, { coordinator: ORPHANAGE, status: "delivered", quantity: 2, unit: "kg", acceptance: "disputed", received: 2 });
    await foodFor(event, { coordinator: ORPHANAGE, status: "delivered", quantity: 3, unit: "kg" }); // nothing recorded yet
    await foodFor(event, { coordinator: OUTREACH, status: "delivered", quantity: 20, unit: "plate", acceptance: "accepted", received: 18 });
    await foodFor(event, { coordinator: OUTREACH, status: "delivered", quantity: 4, unit: "kg", acceptance: "pending" });
    await foodFor(event, { coordinator: OUTREACH, status: "in_transit", quantity: 5, unit: "plate" });
    await foodFor(event, { coordinator: ORPHANAGE, status: "cancelled", quantity: 7, unit: "kg" });
    await foodFor(await newEvent(HOST, { title: "Another event" }), { coordinator: ORPHANAGE, status: "delivered", quantity: 50, unit: "kg", acceptance: "accepted", received: 50 });

    const { food } = await report();
    assert.deepEqual(food.offered, [{ unit: "kg", quantity: 26 }, { unit: "plate", quantity: 25 }]);
    assert.deepEqual(food.orphanage, {
      deliveries: 3,
      received: [{ unit: "kg", quantity: 14.5 }],
      accepted: [{ unit: "kg", quantity: 9.5 }],
      disputed: [{ unit: "kg", quantity: 2 }],
      awaitingConfirmation: [{ unit: "kg", quantity: 3 }]
    });
    assert.deepEqual(food.street, {
      deliveries: 2,
      distributed: [{ unit: "kg", quantity: 4 }, { unit: "plate", quantity: 18 }],
      disputed: []
    });
    assert.deepEqual(food.inProgress, { pickups: 1, quantity: [{ unit: "plate", quantity: 5 }] });
    assert.equal(food.cancelledPickups, 1);
    // No total that adds the two together.
    assert.ok(!("total" in food) && !("delivered" in food));
  });

  test("quantities per unit are added without floating-point dust", () => {
    const list = [];
    addQuantity(list, "kg", 0.1);
    addQuantity(list, "kg", 0.2);
    addQuantity(list, "plate", 3);
    assert.deepEqual(list, [{ unit: "kg", quantity: 0.3 }, { unit: "plate", quantity: 3 }]);
  });
});

describe("who can see a report", () => {
  test("only the event's host: someone else's event 404, other roles 403, logged out 401", async () => {
    const other = await newEvent(OTHER_HOST);
    assert.equal((await api("GET", `/api/events/${other._id}/report`)).status, 404);
    assert.equal((await api("GET", `/api/events/${other._id}/report/download`)).status, 404);
    assert.equal((await api("GET", `/api/events/${event._id}/report`, undefined, DONOR)).status, 403);
    assert.equal((await api("GET", `/api/events/${event._id}/report`, undefined, null)).status, 401);
  });

  test("the consolidated report holds only the host's own events", async () => {
    plan = "enterprise";
    await recordMoney();
    const theirs = await newEvent(OTHER_HOST, { title: "Not yours", budget: 999999 });
    await foodFor(theirs, { coordinator: ORPHANAGE, status: "delivered", quantity: 50, unit: "kg", acceptance: "accepted", received: 50 });
    const res = await api("GET", "/api/events/reports/consolidated");
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.data.events.map((e) => e.title), ["Rafi & Nabila Wedding"]);
    assert.equal(res.body.data.totals.budget, 100000);
    assert.deepEqual(res.body.data.food.orphanage.accepted, []);
  });
});

describe("report levels follow the plan", () => {
  test("Starter: on screen only, without line-by-line detail", async () => {
    await recordMoney();
    const data = await report();
    assert.deepEqual(data.access, { plan: "Starter", level: "standard", canDownload: false, canConsolidate: false });
    assert.equal(data.money.expenses, undefined);
    assert.equal(data.money.contributionLines, undefined);
    assert.equal(data.food.deliveries, undefined);

    const download = await api("GET", `/api/events/${event._id}/report/download`);
    assert.equal(download.status, 403);
    assert.equal(code(download), "PLAN_UPGRADE_REQUIRED");
    assert.match(download.body.error.message, /Plus plan/);
    assert.equal(code(await api("GET", "/api/events/reports/consolidated")), "PLAN_UPGRADE_REQUIRED");
  });

  test("Plus: the same report as a CSV download", async () => {
    plan = "plus";
    await recordMoney();
    assert.equal((await report()).access.canDownload, true);
    const file = await api("GET", `/api/events/${event._id}/report/download`);
    assert.equal(file.status, 200);
    assert.match(file.type, /^text\/csv/);
    assert.match(file.disposition, /attachment; filename="event-report-rafi-nabila-wedding\.csv"/);
    assert.match(file.text, /Confirmed contributions \(received\),15000/);
    assert.match(file.text, /Open pledges \(not counted\),3000/);
    assert.match(file.text, /Nabila Islam,Rafi Ahmed,20000/);
    assert.ok(!file.text.includes("Catering"), "Plus has no expense lines");
    assert.equal(code(await api("GET", "/api/events/reports/consolidated")), "PLAN_UPGRADE_REQUIRED");
  });

  test("Pro: detailed, with every expense, contribution and delivery line", async () => {
    plan = "pro";
    await recordMoney();
    await foodFor(event, { coordinator: OUTREACH, status: "delivered", quantity: 20, unit: "plate", acceptance: "accepted", received: 18 });
    const data = await report();
    assert.equal(data.access.level, "detailed");
    assert.deepEqual(data.money.expenses.map((e) => e.title), ["Catering", "Hall"]);
    assert.equal(data.money.contributionLines.length, 5);
    const open = data.money.contributionLines.find((c) => c.contributor === "Karim Uncle");
    assert.equal(open.status, "pledged");
    assert.equal(open.received, null);
    assert.deepEqual(data.food.deliveries.map((d) => [d.outcome, d.quantity, d.unit]), [["street", 18, "plate"]]);
    // Aggregate street distribution: no receiver names in the report.
    assert.ok(!JSON.stringify(data).includes("Ms Rahima"));

    const file = await api("GET", `/api/events/${event._id}/report/download`);
    assert.match(file.text, /Catering,food,60000,Rafi Ahmed,equal/);
    assert.match(file.text, /Biryani,18,plate,street,accepted/);
  });

  test("Enterprise: one consolidated report across the host's events, on screen and as a file", async () => {
    plan = "enterprise";
    await recordMoney();
    const second = await newEvent(HOST, { title: "Ayaan's Birthday", budget: 20000 });
    await api("POST", `/api/events/${second._id}/expenses`, { title: "Cake", category: "food", amount: 3000, paidBy: "Rafi Ahmed", splitType: "equal" });
    await foodFor(event, { coordinator: ORPHANAGE, status: "delivered", quantity: 10, unit: "kg", acceptance: "accepted", received: 10 });
    await foodFor(second, { coordinator: ORPHANAGE, status: "delivered", quantity: 5, unit: "kg", acceptance: "accepted", received: 5 });
    await foodFor(second, { coordinator: OUTREACH, status: "delivered", quantity: 30, unit: "plate", acceptance: "accepted", received: 30 });

    const res = await api("GET", "/api/events/reports/consolidated");
    assert.equal(res.status, 200, res.text);
    const data = res.body.data;
    assert.equal(data.events.length, 2);
    assert.deepEqual(data.totals, { budget: 120000, spent: 83000, confirmedContributions: 15000, openPledges: 3000, netCost: 68000, outstanding: 21500 });
    assert.deepEqual(data.food.orphanage.accepted, [{ unit: "kg", quantity: 15 }]);
    assert.deepEqual(data.food.street.distributed, [{ unit: "plate", quantity: 30 }]);

    const file = await api("GET", "/api/events/reports/consolidated?format=csv");
    assert.equal(file.status, 200);
    assert.match(file.type, /^text\/csv/);
    assert.ok(file.text.replace(String.fromCharCode(0xfeff), "").startsWith("Consolidated report,2 events"), file.text);
    assert.match(file.text, /Total,,,120000,83000,15000,3000,68000,21500,15 kg,30 plate/);
    assert.equal((await api("GET", "/api/events/reports/consolidated?format=pdf")).status, 400);
  });

  test("names typed by people can't become spreadsheet formulas", () => {
    assert.equal(cell("=HYPERLINK(\"http://x\")"), "\"'=HYPERLINK(\"\"http://x\"\")\"");
    assert.equal(cell("+880171"), "'+880171");
    assert.equal(cell("Rafi, Nabila"), "\"Rafi, Nabila\"");
    assert.equal(cell(-500), "-500");
    assert.equal(cell([{ unit: "kg", quantity: 2 }]), "2 kg");
  });
});
