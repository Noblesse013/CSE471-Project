const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Collector = require("../models/Collector");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const OutcomeRequest = require("../models/OutcomeRequest");
const Notification = require("../models/Notification");
const foodOutcome = require("../utils/foodOutcome");
const { dhakaDateOf } = require("../utils/availability");
const pickupCoordinationRoutes = require("../routes/api/pickupCoordinationRoutes");
const foodOutcomeRoutes = require("../routes/api/foodOutcomeRoutes");
const outcomeRequestRoutes = require("../routes/api/outcomeRequestRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// #99 Every delivered pickup gets a food outcome record, and only the coordinator who received the
// food, the donor whose food it was, and admins can read it (Round 1). The orphanage that received
// it confirms what arrived, once (Round 2). The street outreach group that received it records what
// it handed out, as totals only (Round 3). The tests play the logged-in user with X-Test-User,
// like reservation.test.js.

const HOUR = 60 * 60 * 1000;
const NEARBY = { address: "Dhanmondi, Dhaka", lat: 23.7465, lon: 90.376 };
const OTHER_AREA = { address: "Mirpur 10, Dhaka", lat: 23.8069, lon: 90.3687 };

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api", pickupCoordinationRoutes);
  app.use("/api", foodOutcomeRoutes);
  app.use("/api", outcomeRequestRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

let mongod;
let server;
let base;
let users;
let collector;

async function api(method, path, body, user) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, body: json, text };
}

const actor = (user, overrides = {}) => ({
  _id: String(user._id), name: user.name, role: user.role, status: user.status, ...overrides
});
const code = (res) => res.body && res.body.error && res.body.error.code;
const outcomeOf = (pickup, user) => api("GET", `/api/pickups/${pickup._id}/outcome`, undefined, user && actor(user));
const confirm = (pickup, body, user = users.coordinator) =>
  api("POST", `/api/pickups/${pickup._id}/outcome/confirm`, body, user && actor(user));
const distribute = (pickup, body, user = users.outreach) =>
  api("POST", `/api/pickups/${pickup._id}/outcome/distributions`, body, user && actor(user));
const dispose = (pickup, body, user = users.coordinator) =>
  api("POST", `/api/pickups/${pickup._id}/outcome/disposals`, body, user && actor(user));
const recordShortage = (pickup, body, user = users.coordinator) =>
  api("POST", `/api/pickups/${pickup._id}/outcome/shortages`, body, user && actor(user));
const requestChange = (pickup, body, user = users.donor) =>
  api("POST", `/api/pickups/${pickup._id}/outcome-requests`, body, user && actor(user));
const pickupRequests = (pickup, user = users.donor) =>
  api("GET", `/api/pickups/${pickup._id}/outcome-requests`, undefined, user && actor(user));
const adminRequests = (query = "", user = users.admin) =>
  api("GET", `/api/outcome-requests${query}`, undefined, user && actor(user));
const decide = (request, body, user = users.admin) =>
  api("POST", `/api/outcome-requests/${request._id || request}/decision`, body, user && actor(user));
const errorMessage = (res) => res.body && res.body.error && res.body.error.message;
// What the donor was told about the outcome (the pickup's own status messages are left out).
const outcomeMessages = async (user) =>
  (await Notification.find({ user: user._id, message: /confirmed your|handed out|threw away|found .* missing/ }).sort({ createdAt: 1, _id: 1 }))
    .map((n) => n.message);
// The admin's decision messages (the outcome messages above never start with the admin's name).
const decisionMessages = async (user) =>
  (await Notification.find({ user: user._id, message: { $regex: `^${users.admin.name} (approved|rejected)` } }).sort({ createdAt: 1, _id: 1 }))
    .map((n) => n.message);
const destinationMessages = async (user) =>
  (await Notification.find({ user: user._id, message: /^Hope Orphanage is sending you/ }).sort({ createdAt: 1, _id: 1 }))
    .map((n) => n.message);

// A reserved 5 kg of Chicken biryani, already assigned to Karim, the coordinator's collector.
async function makePickup({ coordinator = users.coordinator, donor = users.donor, pickup: overrides = {} } = {}) {
  const now = Date.now();
  const listing = await FoodListing.create({
    donor: donor._id,
    title: "Chicken biryani",
    quantity: 30,
    remainingQuantity: 25,
    unit: "kg",
    dietaryTags: ["halal"],
    pickupLocation: NEARBY,
    pickupStart: new Date(now - HOUR),
    pickupEnd: new Date(now + 4 * HOUR)
  });
  const request = await FoodRequest.create({
    coordinator: coordinator._id,
    quantity: 10,
    unit: "kg",
    dietaryNeeds: ["halal"],
    location: OTHER_AREA,
    deadline: new Date(now + 10 * HOUR),
    status: "matched",
    reservedQuantity: 5
  });
  const reservation = await Reservation.create({
    listing: listing._id,
    request: request._id,
    coordinator: coordinator._id,
    quantity: 5,
    unit: "kg",
    requestQuantity: 5,
    pickupLocked: true
  });
  const pickup = await Pickup.create({
    reservation: reservation._id,
    coordinator: coordinator._id,
    foodName: "Chicken biryani",
    quantity: 5,
    unit: "kg",
    pickupLocation: NEARBY.address,
    destination: OTHER_AREA.address,
    scheduledPickupTime: new Date(now),
    pickupWindowStart: new Date(now - HOUR),
    pickupWindowEnd: new Date(now + 4 * HOUR),
    status: "assigned",
    collector: collector._id,
    ...overrides
  });
  return { listing, request, reservation, pickup };
}

// Karim presses Mark as collected, Start delivery and Mark delivered, like on his dashboard.
async function deliver(pickup) {
  for (const status of ["collected", "in_transit", "delivered"]) {
    const res = await api("PATCH", `/api/pickups/${pickup._id}/status`, { status }, actor(users.collector));
    assert.equal(res.status, 200, `${status}: ${res.text}`);
  }
  return Pickup.findById(pickup._id);
}

// The same 5 kg, delivered to Street Meals (the outreach group) just now.
async function streetPickup(overrides = {}) {
  const made = await makePickup({ coordinator: users.outreach, ...overrides });
  await deliver(made.pickup);
  return made;
}

// A pickup Karim delivered `hoursAgo` hours ago, before its outcome record existed.
function deliveredBefore(hoursAgo, overrides = {}) {
  const at = new Date(Date.now() - hoursAgo * HOUR);
  const activity = [{ type: "status_changed", fromStatus: "in_transit", toStatus: "delivered", actor: users.collector._id, at }];
  return makePickup({ ...overrides, pickup: { status: "delivered", active: false, deliveredAt: at, activity, ...overrides.pickup } });
}

// A delivered record with no pickup, for the Round 4 foundation tests.
function deliveredRecord({ delivered = 20, unit = "kg", parts = {}, coordinator = users.coordinator, coordinatorType = "orphanage" } = {}) {
  return Delivery.create({
    pickup: new mongoose.Types.ObjectId(),
    coordinator: coordinator._id,
    coordinatorType,
    donor: users.donor._id,
    foodName: "Chicken biryani",
    deliveredQuantity: delivered,
    unit,
    deliveredAt: new Date(),
    quantities: parts
  });
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_food_outcome_test" });
  // The unique index on Delivery.pickup is what keeps one record per pickup under a race.
  await Promise.all([User.syncIndexes(), Collector.syncIndexes(), Pickup.syncIndexes(), Delivery.syncIndexes()]);

  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = "not-used-in-these-tests";
  const created = await User.create([
    { name: "Hope Orphanage", email: "hope@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Street Meals", email: "street@test.org", passwordHash, role: "coordinator", coordinatorType: "outreach", status: "active" },
    { name: "Other Orphanage", email: "other@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Dana Donor", email: "dana@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Other Donor", email: "otherdonor@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Hasan Host", email: "host@test.org", passwordHash, role: "host", status: "active" },
    { name: "Karim Collector", email: "karim@test.org", passwordHash, role: "collector", status: "active" },
    { name: "Ayesha Admin", email: "admin@test.org", passwordHash, role: "admin", status: "active" }
  ]);
  users = {
    coordinator: created[0],
    outreach: created[1],
    otherCoordinator: created[2],
    donor: created[3],
    otherDonor: created[4],
    host: created[5],
    collector: created[6],
    admin: created[7]
  };
  collector = await Collector.create({
    name: users.collector.name,
    phone: "01700000001",
    email: users.collector.email,
    user: users.collector._id,
    coordinator: users.coordinator._id
  });
});

beforeEach(async () => {
  await Promise.all([
    Pickup.deleteMany({}),
    Delivery.deleteMany({}),
    OutcomeRequest.deleteMany({}),
    Reservation.deleteMany({}),
    FoodListing.deleteMany({}),
    FoodRequest.deleteMany({}),
    Notification.deleteMany({})
  ]);
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("the one rule (utils/foodOutcome.js)", () => {
  test("remaining is what the parts leave, and never goes below 0", () => {
    assert.equal(foodOutcome.remainingOf(20, {}), 20);
    assert.equal(foodOutcome.remainingOf(20, { accepted: 15, disputed: 3 }), 2);
    assert.equal(foodOutcome.remainingOf(0.3, { accepted: 0.1, disposed: 0.2 }), 0);
    assert.equal(foodOutcome.remainingOf(5, { accepted: 9 }), 0);
  });

  test("balanceProblem accepts parts that fit and explains the ones that don't", () => {
    assert.equal(foodOutcome.balanceProblem(20, { accepted: 15, disputed: 3, shortage: 2 }), null);
    assert.equal(foodOutcome.balanceProblem(0.3, { accepted: 0.1, disposed: 0.2 }), null, "0.1 + 0.2 kg fits in 0.3 kg");
    assert.match(foodOutcome.balanceProblem(5, { accepted: 4, disposed: 2 }), /more than the 5 delivered/);
    assert.match(foodOutcome.balanceProblem(5, { accepted: -1 }), /0 or more/);
    assert.match(foodOutcome.balanceProblem(5, { accepted: "4" }), /0 or more/);
    assert.match(foodOutcome.balanceProblem(5, { eaten: 1 }), /not a part/);
    assert.match(foodOutcome.balanceProblem(0, {}), /greater than 0/);
  });

  test("outcomeOf: the status follows the recorded parts, and orphanage and street stay apart", () => {
    const delivered = { deliveredAt: new Date(), deliveredQuantity: 20, unit: "kg", coordinatorType: "orphanage" };
    assert.deepEqual(
      { ...foodOutcome.outcomeOf({}), parts: undefined },
      { recorded: false, status: "not_delivered", category: "unclassified", foodName: null, unit: null, delivered: null, deliveredAt: null, received: null, peopleServed: null, parts: undefined, remaining: null }
    );
    const awaiting = foodOutcome.outcomeOf(delivered);
    assert.equal(awaiting.status, "awaiting");
    assert.equal(awaiting.category, "orphanage");
    assert.equal(awaiting.remaining, 20);
    assert.ok(Object.values(awaiting.parts).every((amount) => amount === 0));
    assert.equal(foodOutcome.outcomeOf({ ...delivered, quantities: { accepted: 15 } }).status, "in_progress");
    assert.equal(foodOutcome.outcomeOf({ ...delivered, quantities: { accepted: 15, disposed: 5 } }).status, "complete");
    assert.equal(foodOutcome.outcomeOf({ ...delivered, coordinatorType: "outreach" }).category, "street");
  });
});

describe("recording the outcome when a pickup is delivered", () => {
  test("delivering copies who and what onto the delivery record, and only once", async () => {
    const { listing, pickup } = await makePickup();
    const delivered = await deliver(pickup);

    const records = await Delivery.find({ pickup: pickup._id });
    assert.equal(records.length, 1, "one delivery record per pickup");
    const [record] = records;
    assert.equal(String(record.coordinator), String(users.coordinator._id));
    assert.equal(record.coordinatorType, "orphanage");
    assert.equal(String(record.donor), String(users.donor._id));
    assert.equal(String(record.listing), String(listing._id));
    assert.equal(record.foodName, "Chicken biryani");
    assert.equal(record.deliveredQuantity, 5);
    assert.equal(record.unit, "kg");
    assert.equal(record.deliveredAt.getTime(), delivered.deliveredAt.getTime());
    assert.ok(Delivery.OUTCOME_PARTS.every((part) => record.quantities[part] === 0));
    assert.equal(record.outcomeLog.length, 1);
    assert.equal(record.outcomeLog[0].type, "delivered");
    assert.equal(String(record.outcomeLog[0].actor), String(users.collector._id), "Karim pressed Mark delivered");
    assert.equal(record.outcomeLog[0].quantity, 5);
    // What Assignment 03 and the event report (#100) read is untouched.
    assert.equal(record.acceptanceStatus, "pending");
    assert.equal(record.receipt, null);

    // Recording again (a retry) changes nothing.
    await foodOutcome.recordDeliveredOutcome(delivered);
    const again = await Delivery.findById(record._id);
    assert.equal(again.outcomeLog.length, 1);
    assert.equal(again.deliveredAt.getTime(), record.deliveredAt.getTime());
    assert.equal(await Delivery.countDocuments({ pickup: pickup._id }), 1);
  });

  test("a pickup that isn't delivered gets no outcome", async () => {
    const { pickup } = await makePickup();
    assert.equal(await foodOutcome.recordDeliveredOutcome(pickup), null);
    assert.equal(await Delivery.countDocuments({ pickup: pickup._id }), 0);
  });

  test("two recordings at the same moment still make one record and log the delivery once", async () => {
    const at = new Date(Date.now() - HOUR);
    const { pickup } = await makePickup({
      pickup: {
        status: "delivered",
        active: false,
        deliveredAt: at,
        activity: [{ type: "status_changed", fromStatus: "in_transit", toStatus: "delivered", actor: users.collector._id, at }]
      }
    });
    await Promise.all([foodOutcome.recordDeliveredOutcome(pickup), foodOutcome.recordDeliveredOutcome(pickup)]);
    const records = await Delivery.find({ pickup: pickup._id });
    assert.equal(records.length, 1);
    assert.equal(records[0].outcomeLog.length, 1);
  });

  test("if recording fails, the delivery still succeeds and the record is filled on the first read", async () => {
    const { pickup, reservation } = await makePickup();
    const realRecord = foodOutcome.recordDeliveredOutcome;
    const realError = console.error;
    const logged = [];
    foodOutcome.recordDeliveredOutcome = async () => {
      throw new Error("database hiccup");
    };
    console.error = (...args) => logged.push(args.join(" "));
    try {
      await deliver(pickup);
    } finally {
      foodOutcome.recordDeliveredOutcome = realRecord;
      console.error = realError;
    }
    assert.ok(logged.some((line) => line.includes("database hiccup")), "the failure is logged");
    assert.equal((await Pickup.findById(pickup._id)).status, "delivered");
    assert.equal((await Reservation.findById(reservation._id)).status, "completed");
    const before = await Delivery.findOne({ pickup: pickup._id });
    assert.ok(!before || !before.deliveredAt, "nothing was recorded yet");

    const res = await outcomeOf(pickup, users.coordinator);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.recorded, true);
    assert.equal(res.body.data.delivered, 5);
    assert.deepEqual(res.body.data.log.map((event) => [event.type, event.actor && event.actor.name]), [["delivered", "Karim Collector"]]);
  });

  test("an outreach coordinator's delivery is a street outcome", async () => {
    const { pickup } = await makePickup({ coordinator: users.outreach });
    await deliver(pickup);
    const res = await outcomeOf(pickup, users.outreach);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.category, "street");
    assert.equal(res.body.data.coordinator.name, "Street Meals");
  });

  test("an old Assignment 03 pickup without a reservation has no donor", async () => {
    const pickup = await Pickup.create({
      foodName: "Rice and dal",
      quantity: 12,
      unit: "plate",
      pickupLocation: "Gulshan, Dhaka",
      destination: "Mohakhali, Dhaka",
      scheduledPickupTime: new Date(Date.now() - 2 * HOUR),
      status: "delivered",
      active: false,
      deliveredAt: new Date(Date.now() - HOUR)
    });
    const res = await outcomeOf(pickup, users.admin);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.donor, null);
    assert.equal(res.body.data.coordinator, null);
    assert.equal(res.body.data.category, "unclassified");
    assert.equal(res.body.data.remaining, 12);
  });
});

describe("GET /api/pickups/:id/outcome: who may read it", () => {
  test("the receiving coordinator sees the delivered amount, names only, and the outcome log", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const res = await outcomeOf(pickup, users.coordinator);
    assert.equal(res.status, 200, res.text);
    const data = res.body.data;
    assert.equal(data.recorded, true);
    assert.equal(data.status, "awaiting");
    assert.equal(data.category, "orphanage");
    assert.equal(data.foodName, "Chicken biryani");
    assert.equal(data.delivered, 5);
    assert.equal(data.unit, "kg");
    assert.equal(data.remaining, 5);
    assert.deepEqual(data.coordinator.name, "Hope Orphanage");
    assert.deepEqual(data.donor.name, "Dana Donor");
    assert.deepEqual(data.log.map((event) => ({ type: event.type, quantity: event.quantity, actor: event.actor })), [
      { type: "delivered", quantity: 5, actor: { name: "Karim Collector", role: "collector" } }
    ]);
    assert.ok(!res.text.includes("@test.org"), "no email addresses are shared");
  });

  test("the donor whose food it was and admins can read it too", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    assert.equal((await outcomeOf(pickup, users.donor)).status, 200);
    assert.equal((await outcomeOf(pickup, users.admin)).status, 200);
  });

  test("a host who posted leftovers can read the outcome of their food", async () => {
    const { pickup } = await makePickup({ donor: users.host });
    await deliver(pickup);
    const res = await outcomeOf(pickup, users.host);
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.donor.name, "Hasan Host");
  });

  test("everyone else gets 404, as if the pickup didn't exist", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    for (const user of [users.otherCoordinator, users.outreach, users.otherDonor, users.host, users.collector]) {
      const res = await outcomeOf(pickup, user);
      assert.equal(res.status, 404, `${user.name}: ${res.text}`);
      assert.equal(code(res), "PICKUP_NOT_FOUND");
    }
    // The right coordinator, but their account isn't approved any more.
    const unapproved = await api("GET", `/api/pickups/${pickup._id}/outcome`, undefined, actor(users.coordinator, { status: "pending" }));
    assert.equal(unapproved.status, 404);
  });

  test("login, a valid id and a delivered pickup are required", async () => {
    const { pickup } = await makePickup();
    assert.equal((await outcomeOf(pickup, null)).status, 401);
    assert.equal((await api("GET", "/api/pickups/not-an-id/outcome", undefined, actor(users.admin))).status, 400);
    assert.equal((await api("GET", `/api/pickups/${new mongoose.Types.ObjectId()}/outcome`, undefined, actor(users.admin))).status, 404);

    const early = await outcomeOf(pickup, users.coordinator);
    assert.equal(early.status, 409);
    assert.equal(code(early), "NOT_DELIVERED_YET");
    assert.equal((await outcomeOf(pickup, users.otherCoordinator)).status, 404, "a stranger can't tell it exists");
  });
});

describe("readArrival: what the orphanage says arrived (utils/foodOutcome.js)", () => {
  const kg = { delivered: 20, unit: "kg" };
  const problem = (body, delivery = kg) => foodOutcome.readArrival(body, delivery).error;

  test("partial acceptance: the rest stays as remaining, and what didn't arrive is the shortage", () => {
    const { arrival, error } = foodOutcome.readArrival(
      { received: 18, accepted: 12, disputed: 3, disputeReason: "quality_issue", disputeDetails: "Rice was cold" },
      kg
    );
    assert.equal(error, undefined);
    assert.equal(arrival.received, 18);
    assert.deepEqual(arrival.parts, { shortage: 2, accepted: 12, rejectedUnsafe: 0, disputed: 3 });
    assert.equal(foodOutcome.remainingOf(20, arrival.parts), 3);
    assert.equal(arrival.disputeReason, "quality_issue");
    assert.equal(arrival.safetyReason, null);
  });

  test("amounts that break the rule are explained", () => {
    assert.match(problem({}), /Enter how much arrived/);
    assert.match(problem({ received: 21 }), /more than the 20 kg delivered/);
    assert.match(
      problem({ received: 10, accepted: 8, disputed: 3, disputeReason: "other", disputeDetails: "Two boxes missing" }),
      /add up to 11 kg, which is more than the 10 kg that arrived/
    );
    assert.match(problem({ received: -1 }), /0 or more/);
    assert.match(problem({ received: "20" }), /0 or more/);
    assert.match(problem({ received: 11.5 }, { delivered: 12, unit: "plate" }), /whole number for 'plate'/);
    assert.equal(problem({ received: 0.3, accepted: 0.1, rejectedUnsafe: 0.2, safetyReason: "Smelled sour" }, { delivered: 0.3, unit: "kg" }), undefined);
  });

  test("a safety rejection or a dispute needs its reason", () => {
    assert.match(problem({ received: 20, rejectedUnsafe: 2 }), /why the food was rejected as unsafe/);
    assert.match(problem({ received: 20, disputed: 2, disputeDetails: "Cold" }), /reason for the dispute/);
    assert.match(problem({ received: 20, disputed: 2, disputeReason: "made_up", disputeDetails: "Cold" }), /reason for the dispute/);
    assert.match(problem({ received: 20, disputed: 2, disputeReason: "other" }), /Describe what is disputed/);
  });

  test("a reason is kept only with an amount it explains", () => {
    const { arrival } = foodOutcome.readArrival(
      { received: 20, accepted: 20, safetyReason: "None", disputeReason: "other", disputeDetails: "None", note: "  Served at lunch  " },
      kg
    );
    assert.equal(arrival.safetyReason, null);
    assert.equal(arrival.disputeReason, null);
    assert.equal(arrival.disputeDetails, null);
    assert.equal(arrival.note, "Served at lunch");
  });
});

describe("POST /api/pickups/:id/outcome/confirm: the orphanage confirms what arrived", () => {
  test("full acceptance: everything is accounted for, Assignment 03 sees a receipt, and the donor is told", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const res = await confirm(pickup, { received: 5, accepted: 5, note: "Served at lunch" });
    assert.equal(res.status, 200, res.text);
    assert.match(res.body.message, /let the donor know/);
    const { data } = res.body;
    assert.equal(data.status, "complete");
    assert.equal(data.received, 5);
    assert.equal(data.parts.accepted, 5);
    assert.equal(data.remaining, 0);
    assert.equal(data.confirmation.by.name, "Hope Orphanage");
    assert.equal(data.confirmation.note, "Served at lunch");
    assert.deepEqual(data.actions, {
      confirm: false, distribute: false, dispose: false, shortage: false, requestCorrection: true, requestDestination: false
    });
    assert.deepEqual(data.log.map((event) => [event.type, event.actor && event.actor.name, event.parts]), [
      ["delivered", "Karim Collector", null],
      ["confirmed", "Hope Orphanage", { accepted: 5 }]
    ]);
    assert.ok(!res.text.includes("@test.org"), "no email addresses are shared");

    // Assignment 03 and the event report (#100) read the receipt and the acceptance status.
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.acceptanceStatus, "accepted");
    assert.equal(record.receipt.receivedQuantity, 5);
    assert.equal(record.receipt.unit, "kg");
    assert.equal(record.receipt.receiverName, "Hope Orphanage");
    assert.equal(record.receipt.receivedAt.getTime(), record.deliveredAt.getTime());
    assert.equal(record.disputes.length, 0);

    assert.deepEqual(await outcomeMessages(users.donor), ['Hope Orphanage confirmed your "Chicken biryani": accepted all 5 kg.']);
  });

  test("partial acceptance keeps accepted, disputed and remaining apart, and opens a dispute", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const res = await confirm(pickup, { received: 5, accepted: 3, disputed: 1, disputeReason: "quality_issue", disputeDetails: "One tray was cold" });
    assert.equal(res.status, 200, res.text);
    const { data } = res.body;
    assert.equal(data.status, "in_progress");
    assert.deepEqual([data.parts.accepted, data.parts.disputed, data.remaining], [3, 1, 1]);
    assert.equal(data.confirmation.disputeReason, "quality_issue");
    assert.equal(data.confirmation.disputeDetails, "One tray was cold");

    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.acceptanceStatus, "disputed");
    assert.equal(record.disputes.length, 1);
    assert.deepEqual(
      [record.disputes[0].reason, record.disputes[0].description, record.disputes[0].status],
      ["quality_issue", "One tray was cold", "open"]
    );
    assert.deepEqual(await outcomeMessages(users.donor), [
      'Hope Orphanage confirmed your "Chicken biryani": accepted 3 of 5 kg, 1 kg disputed, 1 kg not decided yet.'
    ]);
  });

  test("what didn't arrive is a shortage, kept apart from what was accepted", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const res = await confirm(pickup, { received: 4, accepted: 4 });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual([res.body.data.parts.shortage, res.body.data.parts.accepted, res.body.data.status], [1, 4, "complete"]);
    assert.equal((await Delivery.findOne({ pickup: pickup._id })).receipt.receivedQuantity, 4);
  });

  test("food rejected as unsafe needs a reason, and never goes back on the food post", async () => {
    const { pickup, listing } = await makePickup();
    await deliver(pickup);
    const before = await FoodListing.findById(listing._id).lean();

    const noReason = await confirm(pickup, { received: 5, accepted: 3, rejectedUnsafe: 2 });
    assert.equal(noReason.status, 400);
    assert.match(errorMessage(noReason), /rejected as unsafe/);

    const res = await confirm(pickup, { received: 5, accepted: 3, rejectedUnsafe: 2, safetyReason: "Smelled sour" });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.parts.rejectedUnsafe, 2);
    assert.equal(res.body.data.confirmation.safetyReason, "Smelled sour");
    const after = await FoodListing.findById(listing._id).lean();
    assert.equal(after.remainingQuantity, before.remainingQuantity, "nothing is put back on the post");
    assert.equal(after.status, before.status);
    assert.equal(await Reservation.countDocuments({ listing: listing._id }), 1, "nobody else is offered it");
  });

  test("amounts that break the rule are refused, and nothing is saved", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    for (const body of [
      {},
      { received: 6 },
      { received: 5, accepted: 4, disputed: 2, disputeReason: "other", disputeDetails: "Two boxes missing" },
      { received: -1 },
      { received: "5" },
      { received: 5, disputed: 1, disputeDetails: "Cold" }
    ]) {
      const res = await confirm(pickup, body);
      assert.equal(res.status, 400, `${JSON.stringify(body)}: ${res.text}`);
      assert.equal(code(res), "VALIDATION_ERROR");
    }
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.confirmation, null);
    assert.equal(record.receipt, null);
    assert.equal(record.outcomeLog.length, 1);
  });

  test("counted food is confirmed in whole numbers", async () => {
    const { pickup } = await makePickup({ pickup: { unit: "plate", quantity: 12 } });
    await deliver(pickup);
    const half = await confirm(pickup, { received: 11.5 });
    assert.equal(half.status, 400);
    assert.match(errorMessage(half), /whole number for 'plate'/);
    const res = await confirm(pickup, { received: 12, accepted: 10 });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.remaining, 2);
  });

  test("only the orphanage that received the food can confirm it", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const body = { received: 5, accepted: 5 };
    for (const user of [users.donor, users.admin]) {
      const res = await confirm(pickup, body, user);
      assert.equal(res.status, 403, `${user.name}: ${res.text}`);
      assert.equal(code(res), "NOT_ALLOWED");
    }
    for (const user of [users.otherCoordinator, users.outreach, users.otherDonor, users.collector]) {
      assert.equal((await confirm(pickup, body, user)).status, 404, user.name);
    }
    const unapproved = await api("POST", `/api/pickups/${pickup._id}/outcome/confirm`, body, actor(users.coordinator, { status: "pending" }));
    assert.equal(unapproved.status, 404);
    assert.equal((await confirm(pickup, body, null)).status, 401);
    assert.equal((await Delivery.findOne({ pickup: pickup._id })).confirmation, null);
  });

  test("a street outreach group can't confirm: it records what it handed out instead", async () => {
    const { pickup } = await makePickup({ coordinator: users.outreach });
    await deliver(pickup);
    const res = await confirm(pickup, { received: 5, accepted: 5 }, users.outreach);
    assert.equal(res.status, 403, res.text);
    assert.deepEqual((await outcomeOf(pickup, users.outreach)).body.data.actions, {
      confirm: false, distribute: true, dispose: true, shortage: true, requestCorrection: true, requestDestination: true
    });
  });

  test("it is confirmed only once, even when two requests arrive together", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const body = { received: 5, accepted: 5 };
    const both = await Promise.all([confirm(pickup, body), confirm(pickup, body)]);
    assert.deepEqual(both.map((res) => res.status).sort(), [200, 409]);
    const again = await confirm(pickup, { received: 5, accepted: 4 });
    assert.equal(again.status, 409);
    assert.equal(code(again), "ALREADY_CONFIRMED");

    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.outcomeLog.filter((event) => event.type === "confirmed").length, 1);
    assert.equal(record.quantities.accepted, 5);
    assert.equal((await outcomeMessages(users.donor)).length, 1, "the donor is told once");
  });

  test("a pickup that isn't delivered can't be confirmed, and one delivered before #99 can", async () => {
    const { pickup } = await makePickup();
    const early = await confirm(pickup, { received: 5, accepted: 5 });
    assert.equal(early.status, 409);
    assert.equal(code(early), "NOT_DELIVERED_YET");

    const at = new Date(Date.now() - HOUR);
    const { pickup: older } = await makePickup({
      pickup: {
        status: "delivered",
        active: false,
        deliveredAt: at,
        activity: [{ type: "status_changed", fromStatus: "in_transit", toStatus: "delivered", actor: users.collector._id, at }]
      }
    });
    const res = await confirm(older, { received: 5, accepted: 5 });
    assert.equal(res.status, 200, res.text);
    assert.deepEqual(res.body.data.log.map((event) => event.type), ["delivered", "confirmed"]);
  });

  test("an Assignment 03 receipt an admin already recorded counts as confirmed", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const now = new Date();
    await Delivery.updateOne(
      { pickup: pickup._id },
      { $set: { receipt: { receivedQuantity: 5, unit: "kg", receiverName: "Salma Begum", receivedAt: now, recordedAt: now }, acceptanceStatus: "accepted" } }
    );
    assert.deepEqual((await outcomeOf(pickup, users.coordinator)).body.data.actions, {
      confirm: false, distribute: false, dispose: true, shortage: true, requestCorrection: true, requestDestination: true
    });
    const res = await confirm(pickup, { received: 5, accepted: 5 });
    assert.equal(res.status, 409);
    assert.equal(code(res), "ALREADY_CONFIRMED");
  });

  test("if telling the donor fails, the confirmation is still saved", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const realCreate = Notification.create;
    const realError = console.error;
    const logged = [];
    Notification.create = async () => {
      throw new Error("bell is down");
    };
    console.error = (...args) => logged.push(args.join(" "));
    let res;
    try {
      res = await confirm(pickup, { received: 5, accepted: 5 });
    } finally {
      Notification.create = realCreate;
      console.error = realError;
    }
    assert.equal(res.status, 200, res.text);
    assert.ok(logged.some((line) => line.includes("bell is down")), "the failure is logged");
    assert.ok((await Delivery.findOne({ pickup: pickup._id })).confirmation);
  });

  test("the outcome tells each screen whether it may confirm", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const own = await outcomeOf(pickup, users.coordinator);
    // Before the orphanage confirms, confirming is the only thing on offer: requests wait for it.
    assert.deepEqual(own.body.data.actions, {
      confirm: true, distribute: false, dispose: false, shortage: false, requestCorrection: false, requestDestination: false
    });
    assert.equal(own.body.data.confirmation, null);
    assert.equal(own.body.data.received, null);
    const expected = {
      [users.donor.name]: { confirm: false, distribute: false, dispose: false, shortage: false, requestCorrection: false, requestDestination: false },
      [users.admin.name]: { confirm: false, distribute: false, dispose: false, shortage: false, requestCorrection: false, requestDestination: false }
    };
    for (const user of [users.donor, users.admin]) {
      assert.deepEqual((await outcomeOf(pickup, user)).body.data.actions, expected[user.name], user.name);
    }
  });
});

describe("readDistribution: street distribution is totals only (utils/foodOutcome.js)", () => {
  // Delivered at 11:00 on 12 Dec in Dhaka; "now" is two days later.
  const kg = { unit: "kg", deliveredAt: new Date("2026-12-12T05:00:00Z"), now: new Date("2026-12-14T06:00:00Z") };
  const entry = { quantity: 8, peopleServed: 40, area: "Kamalapur station" };
  const problem = (body, delivery = kg) => foodOutcome.readDistribution(body, delivery).error;

  test("an entry keeps only its totals, and its day is today in Dhaka when left out", () => {
    const { distribution, error } = foodOutcome.readDistribution({ ...entry, area: "  Kamalapur station  " }, kg);
    assert.equal(error, undefined);
    assert.deepEqual(distribution, { quantity: 8, peopleServed: 40, area: "Kamalapur station", distributedOn: "2026-12-14" });
    // 00:30 on the 15th in Dhaka is still the 14th in UTC.
    const lateNight = foodOutcome.readDistribution(entry, { ...kg, now: new Date("2026-12-14T18:30:00Z") });
    assert.equal(lateNight.distribution.distributedOn, "2026-12-15");
  });

  test("names, phone numbers, accounts and photos are refused, not quietly dropped", () => {
    for (const field of ["recipientName", "phone", "recipients", "photo", "accountId"]) {
      assert.match(problem({ ...entry, [field]: "x" }), new RegExp(`Only totals are recorded: "${field}"`), field);
    }
    assert.match(problem({ ...entry, area: "Near 01712-345678" }), /Leave phone numbers and email addresses out/);
    assert.match(problem({ ...entry, area: "rahim@test.org" }), /Leave phone numbers and email addresses out/);
    assert.equal(problem({ ...entry, area: "Road 12, House 34, Mirpur 10" }), undefined, "short numbers in a place name are fine");
  });

  test("the amount, the people and the area are checked", () => {
    assert.match(problem({ ...entry, quantity: undefined }), /Enter how much you handed out/);
    for (const quantity of [0, -2, "8"]) {
      assert.match(problem({ ...entry, quantity }), /must be a number more than 0/, String(quantity));
    }
    assert.match(problem({ ...entry, quantity: 2.5 }, { ...kg, unit: "plate" }), /whole number for 'plate'/);
    assert.equal(problem({ ...entry, quantity: 2.5 }), undefined, "kg can have decimals");
    assert.match(problem({ ...entry, peopleServed: undefined }), /about how many people/);
    for (const peopleServed of [0, 2.5, "40", 10001]) {
      assert.match(problem({ ...entry, peopleServed }), /whole number from 1 to 10,000/, String(peopleServed));
    }
    assert.match(problem({ ...entry, area: "   " }), /Enter the area/);
    assert.match(problem({ ...entry, area: "x".repeat(101) }), /100 characters/);
  });

  test("the day can't be in the future or before the delivery", () => {
    assert.equal(problem({ ...entry, distributedOn: "2026-12-12" }), undefined, "the delivery day itself is fine");
    assert.match(problem({ ...entry, distributedOn: "2026-12-11" }), /before the food was delivered on 12 Dec 2026/);
    assert.match(problem({ ...entry, distributedOn: "2026-12-15" }), /can't be in the future/);
    for (const distributedOn of ["2026-02-30", "12/12/2026", 20261212]) {
      assert.match(problem({ ...entry, distributedOn }), /real day/, String(distributedOn));
    }
  });
});

describe("POST /api/pickups/:id/outcome/distributions: the outreach group records what it handed out", () => {
  const entry = (quantity, area, overrides = {}) => ({ quantity, peopleServed: quantity * 5, area, ...overrides });

  test("entries add up until nothing remains, and the donor is told the totals", async () => {
    const { pickup } = await streetPickup();
    const first = await distribute(pickup, entry(2, "Kamalapur station"));
    assert.equal(first.status, 201, first.text);
    assert.match(first.body.message, /let the donor know/);
    assert.equal(first.body.data.status, "in_progress");
    assert.deepEqual([first.body.data.parts.distributed, first.body.data.remaining, first.body.data.peopleServed], [2, 3, 10]);
    assert.deepEqual(first.body.data.actions, {
      confirm: false, distribute: true, dispose: true, shortage: true, requestCorrection: true, requestDestination: true
    });

    const second = await distribute(pickup, entry(3, "Sadarghat launch terminal"));
    assert.equal(second.status, 201, second.text);
    const { data } = second.body;
    assert.equal(data.status, "complete");
    assert.deepEqual([data.parts.distributed, data.remaining, data.peopleServed], [5, 0, 25]);
    assert.deepEqual(data.actions, {
      confirm: false, distribute: false, dispose: false, shortage: false, requestCorrection: true, requestDestination: false
    });
    assert.deepEqual(
      data.distributions.map((saved) => [saved.quantity, saved.peopleServed, saved.area, saved.distributedOn, saved.by.name]),
      [
        [2, 10, "Kamalapur station", dhakaDateOf(new Date()), "Street Meals"],
        [3, 15, "Sadarghat launch terminal", dhakaDateOf(new Date()), "Street Meals"]
      ]
    );
    assert.deepEqual(data.log.map((event) => [event.type, event.actor && event.actor.name, event.parts]), [
      ["delivered", "Karim Collector", null],
      ["distributed", "Street Meals", { distributed: 2 }],
      ["distributed", "Street Meals", { distributed: 3 }]
    ]);

    assert.deepEqual(await outcomeMessages(users.donor), [
      'Street Meals handed out 2 kg of your "Chicken biryani" to about 10 people in Kamalapur station.',
      'Street Meals handed out 3 kg of your "Chicken biryani" to about 15 people in Sadarghat launch terminal. That\'s all 5 kg, to about 25 people in total.'
    ]);

    // The donor sees the same totals, with names only.
    const seen = await outcomeOf(pickup, users.donor);
    assert.equal(seen.body.data.distributions.length, 2);
    assert.ok(!seen.text.includes("@test.org"), "no email addresses are shared");

    const more = await distribute(pickup, entry(1, "Motijheel"));
    assert.equal(more.status, 409);
    assert.equal(code(more), "NOTHING_LEFT");
  });

  test("an entry can't use more than remains, and the running total is told", async () => {
    const { pickup } = await streetPickup();
    assert.equal((await distribute(pickup, entry(1.5, "Kamalapur station", { peopleServed: 6 }))).status, 201);
    const tooMuch = await distribute(pickup, entry(4, "Sadarghat"));
    assert.equal(tooMuch.status, 409);
    assert.equal(code(tooMuch), "NOT_ENOUGH_LEFT");
    assert.equal(errorMessage(tooMuch), "Only 3.5 kg is left to record.");

    assert.equal((await distribute(pickup, entry(0.5, "Sadarghat", { peopleServed: 2 }))).status, 201);
    const messages = await outcomeMessages(users.donor);
    assert.equal(messages[1], 'Street Meals handed out 0.5 kg of your "Chicken biryani" to about 2 people in Sadarghat. So far 2 of 5 kg, to about 8 people in total.');
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.deepEqual([record.quantities.distributed, record.distributions.length], [2, 2]);
  });

  test("two entries at the same moment can't both use the same food", async () => {
    const { pickup } = await streetPickup();
    const both = await Promise.all([distribute(pickup, entry(3, "Kamalapur station")), distribute(pickup, entry(3, "Sadarghat"))]);
    assert.deepEqual(both.map((res) => res.status).sort(), [201, 409]);
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.distributed, 3);
    assert.equal(record.distributions.length, 1);
    assert.equal(record.outcomeLog.filter((event) => event.type === "distributed").length, 1);
    assert.equal((await outcomeMessages(users.donor)).length, 1, "the donor is told once");
  });

  test("an entry saved a moment earlier is counted before the next one is saved", async () => {
    const { pickup } = await streetPickup();
    // Both start from the same read, as two requests at the same moment would.
    const stale = await Delivery.findOne({ pickup: pickup._id });
    const today = dhakaDateOf(new Date());
    const save = (quantity, area) => foodOutcome.recordDistribution(stale, { ...entry(quantity, area), distributedOn: today }, users.outreach);
    const first = await save(2, "Kamalapur station");
    const second = await save(2, "Sadarghat");
    assert.ok(first.delivery && second.delivery, "both fit, so both are saved");
    assert.equal(second.delivery.quantities.distributed, 4, "the second was added to the first, not over it");
    assert.deepEqual(await save(2, "Motijheel"), { remaining: 1 });
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.deepEqual([record.quantities.distributed, record.distributions.length], [4, 2]);
  });

  test("names, phone numbers and photos are refused, and only the totals are saved", async () => {
    const { pickup } = await streetPickup();
    const totals = entry(2, "Kamalapur station");
    for (const body of [
      { ...totals, recipientName: "Rahim" },
      { ...totals, recipients: [{ name: "Rahim", phone: "01712345678" }] },
      { ...totals, photo: "data:image/jpeg;base64,/9j/4AAQ" },
      { ...totals, area: "Call 01712 345678" }
    ]) {
      const res = await distribute(pickup, body);
      assert.equal(res.status, 400, `${JSON.stringify(body)}: ${res.text}`);
      assert.equal(code(res), "VALIDATION_ERROR");
    }
    const before = await Delivery.findOne({ pickup: pickup._id });
    assert.deepEqual([before.distributions.length, before.quantities.distributed, before.outcomeLog.length], [0, 0, 1]);

    assert.equal((await distribute(pickup, totals)).status, 201);
    const [saved] = (await Delivery.findOne({ pickup: pickup._id }).lean()).distributions;
    assert.deepEqual(Object.keys(saved).sort(), ["_id", "area", "at", "by", "distributedOn", "peopleServed", "quantity"]);
  });

  test("only the outreach group that received the food can record it", async () => {
    const { pickup } = await streetPickup();
    const body = entry(2, "Kamalapur station");
    const expected = {
      [users.donor.name]: { confirm: false, distribute: false, dispose: false, shortage: false, requestCorrection: true, requestDestination: false },
      [users.admin.name]: { confirm: false, distribute: false, dispose: false, shortage: false, requestCorrection: false, requestDestination: false }
    };
    for (const user of [users.donor, users.admin]) {
      const res = await distribute(pickup, body, user);
      assert.equal(res.status, 403, `${user.name}: ${res.text}`);
      assert.equal(code(res), "NOT_ALLOWED");
      assert.deepEqual((await outcomeOf(pickup, user)).body.data.actions, expected[user.name], user.name);
    }
    for (const user of [users.coordinator, users.otherCoordinator, users.otherDonor, users.collector]) {
      assert.equal((await distribute(pickup, body, user)).status, 404, user.name);
    }
    const unapproved = await api("POST", `/api/pickups/${pickup._id}/outcome/distributions`, body, actor(users.outreach, { status: "pending" }));
    assert.equal(unapproved.status, 404);
    assert.equal((await distribute(pickup, body, null)).status, 401);
    assert.equal((await Delivery.findOne({ pickup: pickup._id })).distributions.length, 0);
  });

  test("an orphanage can't record street distribution: it confirms what arrived instead", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const res = await distribute(pickup, entry(2, "Mirpur 10"), users.coordinator);
    assert.equal(res.status, 403, res.text);
    assert.match(errorMessage(res), /outreach group/);
    const seen = await outcomeOf(pickup, users.coordinator);
    assert.deepEqual([seen.body.data.peopleServed, seen.body.data.distributions], [null, []]);
  });

  test("counted food is handed out in whole numbers", async () => {
    const { pickup } = await streetPickup({ pickup: { unit: "plate", quantity: 12 } });
    const half = await distribute(pickup, entry(2.5, "Kamalapur station", { peopleServed: 3 }));
    assert.equal(half.status, 400);
    assert.match(errorMessage(half), /whole number for 'plate'/);
    const res = await distribute(pickup, entry(12, "Kamalapur station", { peopleServed: 12 }));
    assert.equal(res.status, 201, res.text);
    assert.deepEqual(await outcomeMessages(users.donor), [
      'Street Meals handed out 12 plates of your "Chicken biryani" to about 12 people in Kamalapur station.'
    ]);
  });

  test("entries are listed by the day they were handed out, never before the delivery", async () => {
    const { pickup } = await deliveredBefore(3 * 24, { coordinator: users.outreach });
    const day = (daysAgo) => dhakaDateOf(new Date(Date.now() - daysAgo * 24 * HOUR));
    assert.equal((await distribute(pickup, entry(1, "Sadarghat", { distributedOn: day(1) }))).status, 201);
    const res = await distribute(pickup, entry(1, "Kamalapur station", { distributedOn: day(2) }));
    assert.equal(res.status, 201, res.text);
    assert.deepEqual(
      res.body.data.distributions.map((saved) => [saved.distributedOn, saved.area]),
      [[day(2), "Kamalapur station"], [day(1), "Sadarghat"]]
    );
    const early = await distribute(pickup, entry(1, "Motijheel", { distributedOn: day(4) }));
    assert.equal(early.status, 400);
    assert.match(errorMessage(early), /before the food was delivered/);
  });

  test("a pickup that isn't delivered can't take entries, and a record from before #99 can", async () => {
    const { pickup } = await makePickup({ coordinator: users.outreach });
    const notYet = await distribute(pickup, entry(2, "Kamalapur station"));
    assert.equal(notYet.status, 409);
    assert.equal(code(notYet), "NOT_DELIVERED_YET");

    // An Assignment 03 record made before #99 has no amounts stored at all.
    const { pickup: older } = await deliveredBefore(1, { coordinator: users.outreach });
    await Delivery.collection.insertOne({ pickup: older._id, acceptanceStatus: "pending", disputes: [] });
    const res = await distribute(older, entry(2, "Kamalapur station"));
    assert.equal(res.status, 201, res.text);
    assert.deepEqual(res.body.data.log.map((event) => event.type), ["delivered", "distributed"]);
    assert.equal((await Delivery.collection.findOne({ pickup: older._id })).quantities.distributed, 2);
  });

  test("if telling the donor fails, the entry is still saved", async () => {
    const { pickup } = await streetPickup();
    const realCreate = Notification.create;
    const realError = console.error;
    const logged = [];
    Notification.create = async () => {
      throw new Error("bell is down");
    };
    console.error = (...args) => logged.push(args.join(" "));
    let res;
    try {
      res = await distribute(pickup, entry(2, "Kamalapur station"));
    } finally {
      Notification.create = realCreate;
      console.error = realError;
    }
    assert.equal(res.status, 201, res.text);
    assert.ok(logged.some((line) => line.includes("bell is down")), "the failure is logged");
    assert.equal((await Delivery.findOne({ pickup: pickup._id })).distributions.length, 1);
  });
});

describe("shortages and disposal foundation (Round 4)", () => {
  test("readDisposal accepts a reason and refuses bad amounts, reasons and fields", () => {
    const ok = foodOutcome.readDisposal({ quantity: 2, reason: "spoiled", note: "left in the sun" }, { unit: "kg" });
    assert.deepEqual(ok.disposal, { quantity: 2, reason: "spoiled", note: "left in the sun" });
    assert.match(foodOutcome.readDisposal({ quantity: 2, reason: "smelly" }, { unit: "kg" }).error, /Choose why/);
    assert.match(foodOutcome.readDisposal({ quantity: 0, reason: "spoiled" }, { unit: "kg" }).error, /more than 0/);
    assert.match(foodOutcome.readDisposal({ quantity: 1.5, reason: "spoiled" }, { unit: "plate" }).error, /whole number/);
    assert.match(foodOutcome.readDisposal({ quantity: 1, reason: "spoiled", photo: "x" }, { unit: "kg" }).error, /can't be sent/);
  });

  test("readShortage needs a reason and follows the unit", () => {
    const ok = foodOutcome.readShortage({ quantity: 600, reason: "not in the box" }, { unit: "g" });
    assert.deepEqual(ok.shortage, { quantity: 600, reason: "not in the box", note: null });
    assert.match(foodOutcome.readShortage({ quantity: 1 }, { unit: "kg" }).error, /why/);
    assert.match(foodOutcome.readShortage({ quantity: 0, reason: "missing" }, { unit: "kg" }).error, /more than 0/);
    assert.match(foodOutcome.readShortage({ quantity: 1.5, reason: "missing" }, { unit: "box" }).error, /whole number/);
  });

  test("a disposal comes out of remaining and is logged", async () => {
    const record = await deliveredRecord({ delivered: 20, parts: { accepted: 15, disputed: 2 } });
    const read = foodOutcome.readDisposal({ quantity: 2.5, reason: "expired", note: "fridge off" }, { unit: "kg" });
    const result = await foodOutcome.recordDisposal(record, read.disposal, users.coordinator);
    assert.ok(result.delivery, JSON.stringify(result));

    const saved = await Delivery.findById(record._id);
    assert.equal(saved.quantities.disposed, 2.5);
    assert.equal(saved.disposals.length, 1);
    assert.equal(saved.disposals[0].reason, "expired");
    assert.equal(String(saved.disposals[0].by), String(users.coordinator._id));
    assert.equal(saved.outcomeLog.at(-1).type, "disposed");
    assert.equal(foodOutcome.remainingOf(20, saved.quantities), 0.5);
  });

  test("a disposal can't take more than what remains", async () => {
    const record = await deliveredRecord({ delivered: 5, parts: { accepted: 4 } });
    const read = foodOutcome.readDisposal({ quantity: 2, reason: "spoiled" }, { unit: "kg" });
    const result = await foodOutcome.recordDisposal(record, read.disposal, users.coordinator);
    assert.equal(result.remaining, 1);

    const saved = await Delivery.findById(record._id);
    assert.equal(saved.quantities.disposed, 0);
    assert.equal(saved.disposals.length, 0);
  });

  test("two disposals at once can't use the same food twice", async () => {
    const record = await deliveredRecord({ delivered: 5 });
    const one = foodOutcome.readDisposal({ quantity: 3, reason: "spoiled" }, { unit: "kg" }).disposal;
    const two = foodOutcome.readDisposal({ quantity: 3, reason: "expired" }, { unit: "kg" }).disposal;
    const results = await Promise.all([
      foodOutcome.recordDisposal(record, one, users.coordinator),
      foodOutcome.recordDisposal(record, two, users.coordinator)
    ]);
    assert.equal(results.filter((result) => result.delivery).length, 1);
    assert.equal(results.filter((result) => result.remaining !== undefined).length, 1);

    const saved = await Delivery.findById(record._id);
    assert.equal(saved.quantities.disposed, 3);
    assert.equal(saved.disposals.length, 1);
  });

  test("a later shortage adds to the shortage part and keeps safety-rejected food separate", async () => {
    const record = await deliveredRecord({ delivered: 20, parts: { accepted: 10, rejectedUnsafe: 5, disputed: 2 } });
    const read = foodOutcome.readShortage({ quantity: 1, reason: "left behind at the kitchen" }, { unit: "kg" });
    const result = await foodOutcome.recordShortage(record, read.shortage, users.coordinator);
    assert.ok(result.delivery, JSON.stringify(result));

    const saved = await Delivery.findById(record._id);
    assert.equal(saved.quantities.shortage, 1);
    assert.equal(saved.quantities.rejectedUnsafe, 5);
    assert.equal(saved.shortages.length, 1);
    assert.equal(saved.shortages[0].reason, "left behind at the kitchen");
    assert.equal(saved.outcomeLog.at(-1).type, "shortage");
  });

  test("the outcome view lists shortage and disposal entries with names", async () => {
    const record = await deliveredRecord({ delivered: 10 });
    await foodOutcome.recordDisposal(record, { quantity: 1, reason: "spoiled", note: null }, users.coordinator);
    await foodOutcome.recordShortage(record, { quantity: 2, reason: "missing crate", note: "checked the van" }, users.coordinator);

    const view = await foodOutcome.outcomeView(await Delivery.findById(record._id));
    assert.equal(view.parts.disposed, 1);
    assert.equal(view.parts.shortage, 2);
    assert.equal(view.disposals[0].reason, "spoiled");
    assert.equal(view.disposals[0].by.name, "Hope Orphanage");
    assert.equal(view.shortages[0].reason, "missing crate");
    assert.equal(view.shortages[0].note, "checked the van");
    assert.equal(view.remaining, 7);
  });
});

describe("POST /api/pickups/:id/outcome/disposals and /shortages: lost food (Round 4)", () => {
  test("an orphanage confirms first, then throws some away, and the donor is told", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);

    const tooEarly = await dispose(pickup, { quantity: 1, reason: "spoiled" });
    assert.equal(tooEarly.status, 409);
    assert.equal(code(tooEarly), "CONFIRM_FIRST");
    assert.match(errorMessage(tooEarly), /Confirm what arrived/);

    const confirmed = await confirm(pickup, { received: 5, accepted: 3 });
    assert.equal(confirmed.status, 200, confirmed.text);

    const res = await dispose(pickup, { quantity: 1.5, reason: "spoiled", note: "left in the sun" });
    assert.equal(res.status, 201, res.text);
    assert.match(res.body.message, /let the donor know/);
    assert.deepEqual([res.body.data.parts.disposed, res.body.data.remaining], [1.5, 0.5]);
    assert.equal(res.body.data.disposals[0].reason, "spoiled");
    assert.equal(res.body.data.disposals[0].note, "left in the sun");
    assert.equal(res.body.data.disposals[0].by.name, "Hope Orphanage");
    assert.deepEqual(res.body.data.actions, {
      confirm: false, distribute: false, dispose: true, shortage: true, requestCorrection: true, requestDestination: true
    });
    assert.ok(!res.text.includes("@test.org"), "no email addresses are shared");

    assert.deepEqual(await outcomeMessages(users.donor), [
      'Hope Orphanage confirmed your "Chicken biryani": accepted 3 of 5 kg, 2 kg not decided yet.',
      'Hope Orphanage threw away 1.5 kg of your "Chicken biryani": spoiled.'
    ]);
  });

  test("a shortage found later is kept apart from accepted food and keeps its note", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 2 });

    const res = await recordShortage(pickup, { quantity: 2, reason: "left behind at the kitchen", note: "checked the van" });
    assert.equal(res.status, 201, res.text);
    assert.equal(res.body.data.parts.shortage, 2);
    assert.equal(res.body.data.parts.accepted, 2);
    assert.equal(res.body.data.remaining, 1);
    assert.equal(res.body.data.shortages[0].reason, "left behind at the kitchen");
    assert.equal(res.body.data.shortages[0].note, "checked the van");
    assert.deepEqual(res.body.data.actions, {
      confirm: false, distribute: false, dispose: true, shortage: true, requestCorrection: true, requestDestination: true
    });
    assert.deepEqual(await outcomeMessages(users.donor), [
      'Hope Orphanage confirmed your "Chicken biryani": accepted 2 of 5 kg, 3 kg not decided yet.',
      'Hope Orphanage found 2 kg of your "Chicken biryani" missing: left behind at the kitchen.'
    ]);
  });

  test("street outreach records disposal and shortage without a confirmation", async () => {
    const { pickup } = await streetPickup();
    const disposed = await dispose(pickup, { quantity: 1, reason: "expired" }, users.outreach);
    assert.equal(disposed.status, 201, disposed.text);
    const missing = await recordShortage(pickup, { quantity: 1, reason: "box missing" }, users.outreach);
    assert.equal(missing.status, 201, missing.text);
    assert.deepEqual(
      [missing.body.data.parts.disposed, missing.body.data.parts.shortage, missing.body.data.remaining],
      [1, 1, 3]
    );
  });

  test("only the receiving coordinator records lost food", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 3 });
    const body = { quantity: 1, reason: "other" };
    for (const user of [users.donor, users.admin]) {
      const res = await dispose(pickup, body, user);
      assert.equal(res.status, 403, `${user.name}: ${res.text}`);
      assert.equal(code(res), "NOT_ALLOWED");
    }
    for (const user of [users.otherCoordinator, users.outreach, users.otherDonor, users.collector]) {
      assert.equal((await dispose(pickup, body, user)).status, 404, user.name);
      assert.equal((await recordShortage(pickup, { quantity: 1, reason: "missing" }, user)).status, 404, user.name);
    }
    const unapproved = await api("POST", `/api/pickups/${pickup._id}/outcome/disposals`, body, actor(users.coordinator, { status: "pending" }));
    assert.equal(unapproved.status, 404);
    assert.equal((await dispose(pickup, body, null)).status, 401);
    assert.equal((await Delivery.findOne({ pickup: pickup._id })).disposals.length, 0);
  });

  test("amounts are checked, and two entries at once can't use the same food", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 1 });

    const noReason = await dispose(pickup, { quantity: 1 });
    assert.equal(noReason.status, 400);
    assert.equal(code(noReason), "VALIDATION_ERROR");
    assert.equal((await dispose(pickup, { quantity: 1, reason: "smelly" })).status, 400);
    const tooMuch = await dispose(pickup, { quantity: 5, reason: "spoiled" });
    assert.equal(tooMuch.status, 409);
    assert.equal(code(tooMuch), "NOT_ENOUGH_LEFT");
    const extra = await recordShortage(pickup, { quantity: 1, reason: "missing", photo: "x" });
    assert.equal(extra.status, 400);
    assert.equal((await Delivery.findOne({ pickup: pickup._id })).quantities.disposed, 0);

    const both = await Promise.all([
      dispose(pickup, { quantity: 3, reason: "spoiled" }),
      recordShortage(pickup, { quantity: 3, reason: "missing" })
    ]);
    assert.deepEqual(both.map((res) => res.status).sort(), [201, 409]);
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.disposed + record.quantities.shortage, 3);
  });

  test("the donor sees the entries, and a failed notification doesn't undo the disposal", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 4 });

    const realCreate = Notification.create;
    const realError = console.error;
    const logged = [];
    Notification.create = async () => {
      throw new Error("bell is down");
    };
    console.error = (...args) => logged.push(args.join(" "));
    let res;
    try {
      res = await dispose(pickup, { quantity: 1, reason: "expired" });
    } finally {
      Notification.create = realCreate;
      console.error = realError;
    }
    assert.equal(res.status, 201, res.text);
    assert.ok(logged.some((line) => line.includes("bell is down")), "the failure is logged");
    const seen = await outcomeOf(pickup, users.donor);
    assert.equal(seen.body.data.disposals[0].reason, "expired");
    assert.equal(seen.body.data.parts.disposed, 1);
  });

  test("counted food is recorded in whole numbers", async () => {
    const { pickup } = await makePickup({ pickup: { unit: "plate", quantity: 10 } });
    await deliver(pickup);
    await confirm(pickup, { received: 10, accepted: 8 });
    const half = await dispose(pickup, { quantity: 1.5, reason: "spoiled" });
    assert.equal(half.status, 400);
    assert.match(errorMessage(half), /whole number/);
    const ok = await dispose(pickup, { quantity: 2, reason: "spoiled" });
    assert.equal(ok.status, 201, ok.text);
  });
});

describe("POST /api/pickups/:id/outcome-requests: corrections and destination changes (Round 6)", () => {
  const correction = (overrides = {}) => ({
    type: "correction",
    reason: "The kitchen counted the wrong amount.",
    parts: { accepted: 3, disputed: 1 },
    ...overrides
  });
  const destination = (overrides = {}) => ({
    type: "destination_change",
    reason: "Street Meals can use the rest.",
    destinationCoordinator: String(users.outreach._id),
    quantity: 1,
    ...overrides
  });

  test("a donor requests a correction, and nothing changes until an admin decides", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 4 });

    const res = await requestChange(pickup, correction(), users.donor);
    assert.equal(res.status, 201, res.text);
    assert.match(res.body.message, /admin/);
    const { data } = res.body;
    assert.equal(data.type, "correction");
    assert.equal(data.status, "pending");
    assert.equal(data.reason, "The kitchen counted the wrong amount.");
    assert.equal(data.parts.accepted, 3);
    assert.equal(data.parts.disputed, 1);
    assert.equal(data.parts.shortage, 0);
    assert.equal(data.requestedBy.name, "Dana Donor");
    assert.equal(data.delivery.foodName, "Chicken biryani");
    assert.equal(data.delivery.unit, "kg");
    assert.equal(data.decision, null);
    assert.ok(!res.text.includes("@test.org"));

    // The request itself changed no food.
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.accepted, 4);
    assert.equal(record.quantities.disputed, 0);
    const saved = await OutcomeRequest.findOne({ delivery: record._id });
    assert.equal(saved.status, "pending");
    assert.equal(String(saved.requestedBy), String(users.donor._id));
  });

  test("the receiving coordinator requests a destination change", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 3 });

    const res = await requestChange(pickup, destination({ quantity: 2 }), users.coordinator);
    assert.equal(res.status, 201, res.text);
    const { data } = res.body;
    assert.equal(data.type, "destination_change");
    assert.equal(data.status, "pending");
    assert.equal(data.destinationCoordinator.name, "Street Meals");
    assert.equal(data.quantity, 2);
    assert.equal(data.parts, null);

    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.redirected, 0, "the food hasn't moved yet");
  });

  test("only the right people request; strangers get 404 and admins don't request", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 3 });

    const asDonor = await requestChange(pickup, destination(), users.donor);
    assert.equal(asDonor.status, 403, asDonor.text);
    assert.equal(code(asDonor), "NOT_ALLOWED");
    assert.match(errorMessage(asDonor), /coordinator who received/);

    const asAdmin = await requestChange(pickup, correction(), users.admin);
    assert.equal(asAdmin.status, 403, asAdmin.text);

    for (const user of [users.otherCoordinator, users.outreach, users.otherDonor, users.collector]) {
      assert.equal((await requestChange(pickup, correction(), user)).status, 404, user.name);
    }
    const unapproved = await api(
      "POST",
      `/api/pickups/${pickup._id}/outcome-requests`,
      correction(),
      actor(users.coordinator, { status: "pending" })
    );
    assert.equal(unapproved.status, 404);
    assert.equal((await requestChange(pickup, correction(), null)).status, 401);

    const own = await requestChange(pickup, correction({ parts: { accepted: 2 } }), users.coordinator);
    assert.equal(own.status, 201, own.text);
    assert.equal(await OutcomeRequest.countDocuments({}), 1);
  });

  test("one pending request of each type, and bad requests are refused", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 4 });

    assert.equal((await requestChange(pickup, correction({ parts: { accepted: 3 } }), users.donor)).status, 201);
    const again = await requestChange(pickup, correction({ parts: { accepted: 2 } }), users.donor);
    assert.equal(again.status, 409);
    assert.equal(code(again), "REQUEST_PENDING");

    assert.equal((await requestChange(pickup, destination(), users.coordinator)).status, 201);
    const againDestination = await requestChange(pickup, destination({ quantity: 1 }), users.coordinator);
    assert.equal(againDestination.status, 409);

    const bad = [
      [correction({ type: "refund" }), users.donor],
      [correction({ reason: "  " }), users.donor],
      [correction({ parts: { eaten: 1 } }), users.donor],
      [correction({ parts: { accepted: 6 } }), users.donor],
      [correction({ parts: {} }), users.donor],
      [destination({ destinationCoordinator: String(users.coordinator._id) }), users.coordinator],
      [destination({ destinationCoordinator: String(users.donor._id) }), users.coordinator],
      [destination({ quantity: 2 }), users.coordinator],
      [destination({ quantity: 1, parts: { accepted: 1 } }), users.coordinator]
    ];
    for (const [body, user] of bad) {
      const res = await requestChange(pickup, body, user);
      assert.equal(res.status, 400, `${JSON.stringify(body)}: ${res.text}`);
      assert.equal(code(res), "VALIDATION_ERROR");
    }
    assert.equal(await OutcomeRequest.countDocuments({ status: "pending" }), 2, "only the two good requests");
  });

  test("the outcome offers request actions and names the other approved coordinators", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 3 });

    const asCoordinator = await outcomeOf(pickup, users.coordinator);
    assert.equal(asCoordinator.status, 200, asCoordinator.text);
    assert.equal(asCoordinator.body.data.actions.requestCorrection, true);
    assert.equal(asCoordinator.body.data.actions.requestDestination, true);
    assert.deepEqual(
      asCoordinator.body.data.destinations.map((destination) => destination.name).sort(),
      ["Other Orphanage", "Street Meals"]
    );
    assert.ok(asCoordinator.body.data.destinations.every((destination) => Object.keys(destination).sort().join(",") === "_id,name"));

    const asDonor = await outcomeOf(pickup, users.donor);
    assert.equal(asDonor.body.data.actions.requestCorrection, true);
    assert.equal(asDonor.body.data.actions.requestDestination, false);
    assert.deepEqual(asDonor.body.data.destinations, []);

    const asAdmin = await outcomeOf(pickup, users.admin);
    assert.equal(asAdmin.body.data.actions.requestCorrection, false);
    assert.equal(asAdmin.body.data.actions.requestDestination, false);
    assert.deepEqual(asAdmin.body.data.destinations, []);

    // Nothing left to move: no destination request is offered.
    assert.equal((await dispose(pickup, { quantity: 2, reason: "spoiled" })).status, 201);
    const noneLeft = await outcomeOf(pickup, users.coordinator);
    assert.equal(noneLeft.status, 200, noneLeft.text);
    assert.equal(noneLeft.body.data.actions.requestDestination, false);
    assert.deepEqual(noneLeft.body.data.destinations, []);
    assert.equal(noneLeft.body.data.actions.requestCorrection, true);
  });

  test("the pickup's requests follow the outcome's access, and the admin list is admin-only", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 3 });
    await requestChange(pickup, correction({ parts: { accepted: 2 } }), users.donor);

    for (const user of [users.donor, users.coordinator, users.admin]) {
      const res = await pickupRequests(pickup, user);
      assert.equal(res.status, 200, `${user.name}: ${res.text}`);
      assert.equal(res.body.data.requests.length, 1);
      assert.equal(res.body.data.requests[0].requestedBy.name, "Dana Donor");
      assert.ok(!res.text.includes("@test.org"));
    }
    for (const user of [users.otherCoordinator, users.outreach, users.otherDonor, users.collector]) {
      assert.equal((await pickupRequests(pickup, user)).status, 404, user.name);
    }

    const pending = await adminRequests("?status=pending");
    assert.equal(pending.status, 200, pending.text);
    assert.equal(pending.body.data.requests.length, 1);
    assert.equal(pending.body.data.requests[0].delivery.foodName, "Chicken biryani");
    assert.equal((await adminRequests("?status=approved")).body.data.requests.length, 0);
    assert.equal((await adminRequests("", users.donor)).status, 403);
    assert.equal((await adminRequests("", users.coordinator)).status, 403);
    const badStatus = await adminRequests("?status=done");
    assert.equal(badStatus.status, 400);
    assert.equal(code(badStatus), "VALIDATION_ERROR");
    assert.equal((await adminRequests("", null)).status, 401);
  });

  test("a pickup that isn't delivered can't take requests", async () => {
    const { pickup } = await makePickup();
    const res = await requestChange(pickup, correction(), users.donor);
    assert.equal(res.status, 409);
    assert.equal(code(res), "NOT_DELIVERED_YET");
    assert.equal(await OutcomeRequest.countDocuments({}), 0);
  });

  test("an orphanage's food takes requests only after it confirmed what arrived", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);

    for (const user of [users.coordinator, users.donor]) {
      const seen = await outcomeOf(pickup, user);
      assert.equal(seen.body.data.actions.requestCorrection, false, user.name);
      assert.equal(seen.body.data.actions.requestDestination, false, user.name);
    }
    const early = [
      [correction(), users.donor],
      [correction(), users.coordinator],
      [destination(), users.coordinator]
    ];
    for (const [body, user] of early) {
      const res = await requestChange(pickup, body, user);
      assert.equal(res.status, 409, `${body.type} by ${user.name}: ${res.text}`);
      assert.equal(code(res), "CONFIRM_FIRST");
      assert.match(errorMessage(res), /must confirm what arrived/);
    }
    // Who may ask is still checked first.
    assert.equal((await requestChange(pickup, destination(), users.donor)).status, 403);
    assert.equal(await OutcomeRequest.countDocuments({}), 0);

    await confirm(pickup, { received: 5, accepted: 3 });
    const afterConfirm = await outcomeOf(pickup, users.coordinator);
    assert.equal(afterConfirm.body.data.actions.requestCorrection, true);
    assert.equal(afterConfirm.body.data.actions.requestDestination, true);
    assert.equal((await requestChange(pickup, correction({ parts: { accepted: 2 } }), users.donor)).status, 201);
    assert.equal((await requestChange(pickup, destination(), users.coordinator)).status, 201);
  });

  test("an older waiting request can't be applied before the orphanage confirms", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    const record = await Delivery.findOne({ pickup: pickup._id });
    // Made before requests had to wait for the confirmation.
    const waiting = await OutcomeRequest.create({
      delivery: record._id, requestedBy: users.coordinator._id, type: "destination_change",
      reason: "Street Meals can use it.", destinationCoordinator: users.outreach._id, quantity: 2
    });

    const tooEarly = await decide(waiting, { decision: "approved", note: "Fine." });
    assert.equal(tooEarly.status, 409, tooEarly.text);
    assert.equal(code(tooEarly), "CONFIRM_FIRST");
    assert.equal((await OutcomeRequest.findById(waiting._id)).status, "pending", "it waits");
    assert.equal((await Delivery.findById(record._id)).quantities.redirected, 0, "no food moved");

    // After the orphanage confirms all of it as accepted, there is nothing left to move.
    assert.equal((await confirm(pickup, { received: 5, accepted: 5 })).status, 200);
    const late = await decide(waiting, { decision: "approved", note: "Fine." });
    assert.equal(late.status, 409, late.text);
    assert.equal(code(late), "BALANCE_CHANGED");
    const seen = await outcomeOf(pickup, users.coordinator);
    assert.equal(seen.body.data.parts.accepted, 5);
    assert.equal(seen.body.data.parts.redirected, 0);
    assert.equal(seen.body.data.remaining, 0);

    // Rejecting never needs the confirmation: it changes no food.
    const other = await OutcomeRequest.create({
      delivery: record._id, requestedBy: users.donor._id, type: "correction",
      reason: "Recount.", parts: { accepted: 4 }
    });
    assert.equal((await decide(other, { decision: "rejected", note: "The count was right." })).status, 200);
  });

  test("confirming never adds on top of parts recorded earlier", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    // An older record where food was moved before the orphanage confirmed.
    await Delivery.updateOne({ pickup: pickup._id }, { $set: { "quantities.redirected": 2 } });

    const res = await confirm(pickup, { received: 5, accepted: 5 });
    assert.equal(res.status, 409, res.text);
    assert.equal(code(res), "OUTCOME_CHANGED");
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.confirmation, null);
    assert.equal(record.quantities.accepted, 0);
    assert.equal(record.quantities.redirected, 2);
    assert.ok(foodOutcome.remainingOf(record.deliveredQuantity, record.quantities) >= 0);
  });

  test("an admin approves a correction, and only the named parts change", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 4 });
    const created = await requestChange(pickup, correction({ parts: { accepted: 3, disputed: 1 } }), users.donor);
    assert.equal(created.status, 201, created.text);

    const res = await decide(created.body.data, { decision: "approved", note: "Counted again with the kitchen." });
    assert.equal(res.status, 200, res.text);
    assert.match(res.body.message, /approved/);
    assert.equal(res.body.data.status, "approved");
    assert.equal(res.body.data.decision.by.name, "Ayesha Admin");
    assert.equal(res.body.data.decision.note, "Counted again with the kitchen.");

    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.accepted, 3);
    assert.equal(record.quantities.disputed, 1);
    assert.equal(record.quantities.distributed, 0, "a part nobody named is left alone");
    assert.equal(record.quantities.shortage, 0);
    const event = record.outcomeLog.at(-1);
    assert.equal(event.type, "correction");
    assert.equal(event.actor.toString(), users.admin._id.toString());
    assert.deepEqual(
      [event.parts.accepted, event.parts.disputed, event.parts.shortage],
      [3, 1, 0]
    );
    assert.deepEqual(await decisionMessages(users.donor), [
      'Ayesha Admin approved a correction to "Chicken biryani": accepted 3 kg, disputed 1 kg. Note: Counted again with the kitchen.'
    ]);
  });

  test("an approved destination change moves only remaining food and tells the new coordinator", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 3 });
    const created = await requestChange(pickup, destination({ quantity: 2 }), users.coordinator);
    assert.equal(created.status, 201, created.text);

    const res = await decide(created.body.data, { decision: "approved", note: "Street Meals can use it." });
    assert.equal(res.status, 200, res.text);
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.redirected, 2);
    assert.equal(record.quantities.accepted, 3);
    const event = record.outcomeLog.at(-1);
    assert.equal(event.type, "redirected");
    assert.equal(event.note, "Moved to Street Meals");
    assert.deepEqual(await decisionMessages(users.coordinator), [
      'Ayesha Admin approved moving 2 kg of "Chicken biryani" to Street Meals. Note: Street Meals can use it.'
    ]);
    assert.equal((await decisionMessages(users.donor)).length, 1, "the donor is told too");
    assert.deepEqual(await destinationMessages(users.outreach), [
      'Hope Orphanage is sending you 2 kg of "Chicken biryani". Note: Street Meals can use it.'
    ]);
  });

  test("rejecting a request changes no food and keeps the note", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 4 });
    const created = await requestChange(pickup, correction({ parts: { accepted: 2 } }), users.donor);

    const res = await decide(created.body.data, { decision: "rejected", note: "The original count was right." });
    assert.equal(res.status, 200, res.text);
    assert.equal(res.body.data.status, "rejected");
    assert.equal(res.body.data.decision.note, "The original count was right.");
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.accepted, 4);
    assert.ok(!record.outcomeLog.some((event) => event.type === "correction"));
    assert.equal(await OutcomeRequest.countDocuments({ status: "pending" }), 0);
    assert.deepEqual(await decisionMessages(users.donor), [
      'Ayesha Admin rejected a correction to "Chicken biryani": The original count was right.'
    ]);
  });

  test("only an admin decides, the note is required, and a decision is final", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 4 });
    const created = await requestChange(pickup, correction(), users.donor);
    const request = created.body.data;

    for (const user of [users.donor, users.coordinator, users.outreach]) {
      const res = await decide(request, { decision: "approved", note: "Fix it" }, user);
      assert.equal(res.status, 403, `${user.name}: ${res.text}`);
      assert.equal(code(res), "NOT_ALLOWED");
    }
    assert.equal((await decide(request, { decision: "approved", note: "Fix it" }, null)).status, 401);
    assert.equal((await decide(new mongoose.Types.ObjectId(), { decision: "approved", note: "Fix it" })).status, 404);

    for (const body of [
      { decision: "approved" },
      { decision: "maybe", note: "Fix it" },
      { decision: "approved", note: "   " },
      { decision: "approved", note: "Fix it", extra: true }
    ]) {
      const res = await decide(request, body);
      assert.equal(res.status, 400, `${JSON.stringify(body)}: ${res.text}`);
      assert.equal(code(res), "VALIDATION_ERROR");
    }

    assert.equal((await decide(request, { decision: "approved", note: "Fix it" })).status, 200);
    const again = await decide(request, { decision: "rejected", note: "Changed my mind" });
    assert.equal(again.status, 409);
    assert.equal(code(again), "ALREADY_DECIDED");
    assert.equal((await OutcomeRequest.findById(request._id)).status, "approved");
  });

  test("two admins deciding at once: one wins and the food moves once", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 3 });
    const created = await requestChange(pickup, destination({ quantity: 2 }), users.coordinator);

    const both = await Promise.all([
      decide(created.body.data, { decision: "approved", note: "First look" }),
      decide(created.body.data, { decision: "approved", note: "Second look" })
    ]);
    assert.deepEqual(both.map((res) => res.status).sort(), [200, 409]);
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.redirected, 2, "the amount is applied once");
    assert.equal(record.outcomeLog.filter((event) => event.type === "redirected").length, 1);
  });

  test("safety-rejected food can't be moved, and the request waits again", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 0, rejectedUnsafe: 3, safetyReason: "Sat out too long." });
    const created = await requestChange(pickup, destination({ quantity: 2 }), users.coordinator);
    assert.equal(created.status, 201, created.text);

    // The two safe kilograms are thrown away before the admin decides.
    assert.equal((await dispose(pickup, { quantity: 2, reason: "spoiled" })).status, 201);

    const res = await decide(created.body.data, { decision: "approved", note: "Move the rest." });
    assert.equal(res.status, 409);
    assert.equal(code(res), "BALANCE_CHANGED");
    const waiting = await OutcomeRequest.findById(created.body.data._id);
    assert.equal(waiting.status, "pending");
    assert.equal(waiting.decision, null);
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.redirected, 0);

    const rejected = await decide(created.body.data, { decision: "rejected", note: "No safe food is left to move." });
    assert.equal(rejected.status, 200, rejected.text);
    assert.equal(rejected.body.data.status, "rejected");
    assert.deepEqual(await destinationMessages(users.outreach), [], "the new coordinator is never told");
  });

  test("a failed notification doesn't undo an approved correction", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    await confirm(pickup, { received: 5, accepted: 4 });
    const created = await requestChange(pickup, correction({ parts: { accepted: 3 } }), users.donor);

    const realCreate = Notification.create;
    const realError = console.error;
    const logged = [];
    Notification.create = async () => {
      throw new Error("bell is down");
    };
    console.error = (...args) => logged.push(args.join(" "));
    let res;
    try {
      res = await decide(created.body.data, { decision: "approved", note: "Recount" });
    } finally {
      Notification.create = realCreate;
      console.error = realError;
    }
    assert.equal(res.status, 200, res.text);
    assert.ok(logged.some((line) => line.includes("bell is down")), "the failure is logged");
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.equal(record.quantities.accepted, 3);
    assert.equal((await OutcomeRequest.findById(created.body.data._id)).status, "approved");
  });
});
