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
const foodOutcome = require("../utils/foodOutcome");
const pickupCoordinationRoutes = require("../routes/api/pickupCoordinationRoutes");
const foodOutcomeRoutes = require("../routes/api/foodOutcomeRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// #99 Round 1: every delivered pickup gets a food outcome record, and only the coordinator who
// received the food, the donor whose food it was, and admins can read it. The tests play the
// logged-in user with X-Test-User, like reservation.test.js.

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
    Reservation.deleteMany({}),
    FoodListing.deleteMany({}),
    FoodRequest.deleteMany({})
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
      { recorded: false, status: "not_delivered", category: "unclassified", foodName: null, unit: null, delivered: null, deliveredAt: null, parts: undefined, remaining: null }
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
