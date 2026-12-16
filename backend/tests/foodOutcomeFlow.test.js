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
const pickupCoordinationRoutes = require("../routes/api/pickupCoordinationRoutes");
const foodOutcomeRoutes = require("../routes/api/foodOutcomeRoutes");
const outcomeRequestRoutes = require("../routes/api/outcomeRequestRoutes");
const foodHistoryRoutes = require("../routes/api/foodHistoryRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// #99 The whole feature, end to end: a pickup is delivered, the orphanage confirms part of it,
// some is thrown away, the donor asks for a correction, an admin approves it, and the donation and
// waste history shows the result. One access matrix then checks every role against the outcome,
// its requests, the admin list, the decision and the history. The destination-change flow is
// covered at the end. The tests play the logged-in user with X-Test-User, like foodOutcome.test.js.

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
  app.use("/api", foodHistoryRoutes);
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

const actor = (user) => ({ _id: String(user._id), name: user.name, role: user.role, status: user.status });
const code = (res) => res.body && res.body.error && res.body.error.code;
const outcomeOf = (pickup, user) => api("GET", `/api/pickups/${pickup._id}/outcome`, undefined, user && actor(user));
const confirm = (pickup, body, user = users.coordinator) =>
  api("POST", `/api/pickups/${pickup._id}/outcome/confirm`, body, user && actor(user));
const dispose = (pickup, body, user = users.coordinator) =>
  api("POST", `/api/pickups/${pickup._id}/outcome/disposals`, body, user && actor(user));
const requestChange = (pickup, body, user = users.donor) =>
  api("POST", `/api/pickups/${pickup._id}/outcome-requests`, body, user && actor(user));
const pickupRequests = (pickup, user = users.donor) =>
  api("GET", `/api/pickups/${pickup._id}/outcome-requests`, undefined, user && actor(user));
const adminRequests = (query = "", user = users.admin) =>
  api("GET", `/api/outcome-requests${query}`, undefined, user && actor(user));
const decide = (request, body, user = users.admin) =>
  api("POST", `/api/outcome-requests/${request._id || request}/decision`, body, user && actor(user));
const history = (query = "", user = users.donor) =>
  api("GET", `/api/food-history${query}`, undefined, user && actor(user));
const messagesTo = async (user, pattern) =>
  (await Notification.find({ user: user._id, message: pattern }).sort({ createdAt: 1, _id: 1 })).map((n) => n.message);

// A reserved 20 kg of Chicken biryani, assigned to Karim, Hope Orphanage's collector.
async function makePickup({ quantity = 20 } = {}) {
  const now = Date.now();
  const listing = await FoodListing.create({
    donor: users.donor._id,
    title: "Chicken biryani",
    quantity: 30,
    remainingQuantity: 10,
    unit: "kg",
    dietaryTags: ["halal"],
    pickupLocation: NEARBY,
    pickupStart: new Date(now - HOUR),
    pickupEnd: new Date(now + 4 * HOUR)
  });
  const request = await FoodRequest.create({
    coordinator: users.coordinator._id,
    quantity: quantity,
    unit: "kg",
    dietaryNeeds: ["halal"],
    location: OTHER_AREA,
    deadline: new Date(now + 10 * HOUR),
    status: "matched",
    reservedQuantity: quantity
  });
  const reservation = await Reservation.create({
    listing: listing._id,
    request: request._id,
    coordinator: users.coordinator._id,
    quantity,
    unit: "kg",
    requestQuantity: quantity,
    pickupLocked: true
  });
  const pickup = await Pickup.create({
    reservation: reservation._id,
    coordinator: users.coordinator._id,
    foodName: "Chicken biryani",
    quantity,
    unit: "kg",
    pickupLocation: NEARBY.address,
    destination: OTHER_AREA.address,
    scheduledPickupTime: new Date(now),
    pickupWindowStart: new Date(now - HOUR),
    pickupWindowEnd: new Date(now + 4 * HOUR),
    status: "assigned",
    collector: collector._id
  });
  return { listing, request, reservation, pickup };
}

// Karim presses Mark as collected, Start delivery and Mark delivered.
async function deliver(pickup) {
  for (const status of ["collected", "in_transit", "delivered"]) {
    const res = await api("PATCH", `/api/pickups/${pickup._id}/status`, { status }, actor(users.collector));
    assert.equal(res.status, 200, `${status}: ${res.text}`);
  }
}

const CONFIRM_BODY = {
  received: 20,
  accepted: 15,
  disputed: 2,
  disputeReason: "quantity_mismatch",
  disputeDetails: "Two kg were missing from the trays."
};

// The full story: deliver 20 kg, confirm 15 accepted + 2 disputed (3 remaining), throw 2 away,
// the donor asks to correct the accepted/disputed split, and an admin approves it.
async function runFlow() {
  const { pickup } = await makePickup();
  await deliver(pickup);

  const confirmed = await confirm(pickup, CONFIRM_BODY);
  assert.equal(confirmed.status, 200, confirmed.text);
  assert.equal(confirmed.body.data.remaining, 3);

  const disposed = await dispose(pickup, { quantity: 2, reason: "spoiled", note: "left in the sun" });
  assert.equal(disposed.status, 201, disposed.text);
  assert.equal(disposed.body.data.remaining, 1);

  const requested = await requestChange(pickup, {
    type: "correction",
    reason: "The kitchen counted the wrong amount.",
    parts: { accepted: 14, disputed: 3 }
  }, users.donor);
  assert.equal(requested.status, 201, requested.text);
  assert.equal(requested.body.data.status, "pending");

  const decided = await decide(requested.body.data._id, {
    decision: "approved",
    note: "Checked the delivery note and approved."
  });
  assert.equal(decided.status, 200, decided.text);
  assert.equal(decided.body.data.status, "approved");

  return { pickup, requestId: requested.body.data._id };
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_food_outcome_flow_test" });
  await Promise.all([
    User.syncIndexes(), Collector.syncIndexes(), Pickup.syncIndexes(), Delivery.syncIndexes(), OutcomeRequest.syncIndexes()
  ]);

  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = "not-used-in-these-tests";
  const created = await User.create([
    { name: "Hope Orphanage", email: "hope@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Street Meals", email: "street@test.org", passwordHash, role: "coordinator", coordinatorType: "outreach", status: "active" },
    { name: "Other Orphanage", email: "other@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Pending Orphanage", email: "pending@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "pending" },
    { name: "Dana Donor", email: "dana@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Other Donor", email: "otherdonor@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Hasan Host", email: "host@test.org", passwordHash, role: "host", status: "active" },
    { name: "Vera Vendor", email: "vendor@test.org", passwordHash, role: "vendor", status: "active" },
    { name: "Karim Collector", email: "karim@test.org", passwordHash, role: "collector", status: "active" },
    { name: "Ayesha Admin", email: "admin@test.org", passwordHash, role: "admin", status: "active" }
  ]);
  users = {
    coordinator: created[0],
    outreach: created[1],
    otherCoordinator: created[2],
    pendingCoordinator: created[3],
    donor: created[4],
    otherDonor: created[5],
    host: created[6],
    vendor: created[7],
    collector: created[8],
    admin: created[9]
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

describe("the whole #99 flow", () => {
  test("deliver 20 kg, confirm part, dispose, correct and approve, and history shows the result", async () => {
    const { pickup } = await runFlow();

    // The outcome after the approval: only the named parts changed, and the balance still holds.
    const outcome = await outcomeOf(pickup, users.donor);
    assert.equal(outcome.status, 200, outcome.text);
    const { data } = outcome.body;
    assert.equal(data.delivered, 20);
    assert.deepEqual(
      [data.parts.accepted, data.parts.disputed, data.parts.disposed, data.parts.shortage],
      [14, 3, 2, 0]
    );
    assert.equal(data.remaining, 1);
    assert.equal(data.parts.accepted + data.parts.disputed + data.parts.disposed + data.remaining, data.delivered);
    assert.equal(data.confirmation.disputeReason, "quantity_mismatch");
    assert.equal(data.disposals[0].reason, "spoiled");
    assert.equal(data.disposals[0].note, "left in the sun");

    // Every change is logged: delivered, confirmed, disposed, then the admin's correction.
    assert.deepEqual(data.log.map((event) => event.type), ["delivered", "confirmed", "disposed", "correction"]);
    const correction = data.log.at(-1);
    assert.equal(correction.actor.name, "Ayesha Admin");
    assert.deepEqual([correction.parts.accepted, correction.parts.disputed], [14, 3]);

    // The stored record and the request agree with the screen.
    const record = await Delivery.findOne({ pickup: pickup._id });
    assert.deepEqual(
      [record.quantities.accepted, record.quantities.disputed, record.quantities.disposed],
      [14, 3, 2]
    );
    const requests = await pickupRequests(pickup, users.donor);
    assert.equal(requests.status, 200, requests.text);
    assert.equal(requests.body.data.requests.length, 1);
    const request = requests.body.data.requests[0];
    assert.equal(request.type, "correction");
    assert.equal(request.status, "approved");
    assert.equal(request.reason, "The kitchen counted the wrong amount.");
    assert.equal(request.requestedBy.name, "Dana Donor");
    assert.equal(request.decision.by.name, "Ayesha Admin");
    assert.equal(request.decision.note, "Checked the delivery note and approved.");
    assert.ok(!requests.text.includes("@test.org"), "names only, never emails");

    // The donor was told the decision with the admin's note.
    const decisionMessages = await messagesTo(users.donor, /^Ayesha Admin approved a correction/);
    assert.equal(decisionMessages.length, 1);
    assert.match(decisionMessages[0], /accepted 14 kg/);
    assert.match(decisionMessages[0], /disputed 3 kg/);
    assert.match(decisionMessages[0], /Checked the delivery note and approved\./);

    // The donation and waste history reflects the corrected record, with totals per unit.
    const page = await history("", users.donor);
    assert.equal(page.status, 200, page.text);
    const { records, totals, total, page: pageNumber } = page.body.data;
    assert.deepEqual([total, pageNumber, records.length], [1, 1, 1]);
    const row = records[0];
    assert.equal(row.foodName, "Chicken biryani");
    assert.equal(row.unit, "kg");
    assert.equal(row.delivered, 20);
    assert.deepEqual([row.parts.accepted, row.parts.disputed, row.parts.disposed, row.remaining], [14, 3, 2, 1]);
    assert.equal(row.donor.name, "Dana Donor");
    assert.equal(row.coordinator.name, "Hope Orphanage");
    assert.deepEqual(totals, [{ unit: "kg", records: 1, delivered: 20, accepted: 14, distributed: 0, wasted: 2 }]);
    assert.ok(!page.text.includes("@test.org"), "names only, never emails");

    // Search and kind filters see the same corrected record.
    assert.equal((await history("?q=BIRYANI", users.donor)).body.data.total, 1);
    assert.equal((await history("?q=rice", users.donor)).body.data.total, 0);
    assert.equal((await history("?kind=wasted", users.donor)).body.data.total, 1);
    assert.equal((await history("?kind=accepted", users.donor)).body.data.total, 1);
    assert.equal((await history("?kind=distributed", users.donor)).body.data.total, 0);
  });

  test("one access matrix: every role against the outcome, requests, admin list, decision and history", async () => {
    const { pickup, requestId } = await runFlow();

    const seeOutcome = { 200: [users.admin, users.coordinator, users.donor], 404: [users.outreach, users.otherCoordinator, users.otherDonor, users.host, users.vendor, users.collector, users.pendingCoordinator] };
    for (const [status, allowed] of Object.entries(seeOutcome)) {
      for (const user of allowed) {
        assert.equal((await outcomeOf(pickup, user)).status, Number(status), `outcome: ${user.name}`);
        assert.equal((await pickupRequests(pickup, user)).status, Number(status), `requests: ${user.name}`);
      }
    }
    assert.equal((await outcomeOf(pickup, null)).status, 401);
    assert.equal((await pickupRequests(pickup, null)).status, 401);

    // The admin review list is admin-only.
    const list = await adminRequests("?status=approved");
    assert.equal(list.status, 200, list.text);
    assert.equal(list.body.data.requests.length, 1);
    assert.equal(list.body.data.requests[0]._id, requestId);
    for (const user of [users.coordinator, users.donor, users.collector]) {
      const res = await adminRequests("", user);
      assert.equal(res.status, 403, `${user.name}: ${res.text}`);
      assert.equal(code(res), "NOT_ALLOWED");
    }
    assert.equal((await adminRequests("", null)).status, 401);

    // Only an admin decides, even on a request that is already decided.
    for (const user of [users.donor, users.coordinator, users.collector]) {
      assert.equal((await decide(requestId, { decision: "rejected", note: "No." }, user)).status, 403, user.name);
    }
    assert.equal((await decide(requestId, { decision: "rejected", note: "No." }, null)).status, 401);

    // History keeps each role inside its own records.
    const historyCounts = [
      [users.admin, 1], [users.coordinator, 1], [users.donor, 1],
      [users.outreach, 0], [users.otherCoordinator, 0], [users.otherDonor, 0], [users.host, 0]
    ];
    for (const [user, count] of historyCounts) {
      const res = await history("", user);
      assert.equal(res.status, 200, `${user.name}: ${res.text}`);
      assert.equal(res.body.data.total, count, user.name);
    }
    for (const user of [users.vendor, users.collector, users.pendingCoordinator]) {
      const res = await history("", user);
      assert.equal(res.status, 403, `${user.name}: ${res.text}`);
      assert.equal(code(res), "NOT_ALLOWED");
    }
    assert.equal((await history("", null)).status, 401);
  });

  test("an approved destination change moves only remaining food, and the new coordinator is told", async () => {
    const { pickup } = await makePickup();
    await deliver(pickup);
    assert.equal((await confirm(pickup, CONFIRM_BODY)).status, 200);

    const requested = await requestChange(pickup, {
      type: "destination_change",
      reason: "The orphanage is full.",
      destinationCoordinator: String(users.outreach._id),
      quantity: 2
    }, users.coordinator);
    assert.equal(requested.status, 201, requested.text);
    assert.equal(requested.body.data.destinationCoordinator.name, "Street Meals");

    // Nothing has moved yet.
    const before = await outcomeOf(pickup, users.coordinator);
    assert.equal(before.body.data.parts.redirected, 0);
    assert.equal(before.body.data.remaining, 3);

    const decided = await decide(requested.body.data._id, {
      decision: "approved",
      note: "The other orphanage has space."
    });
    assert.equal(decided.status, 200, decided.text);

    const after = await outcomeOf(pickup, users.coordinator);
    assert.equal(after.body.data.parts.redirected, 2);
    assert.equal(after.body.data.remaining, 1);
    assert.equal(after.body.data.parts.accepted, 15);
    const event = after.body.data.log.at(-1);
    assert.equal(event.type, "redirected");
    assert.equal(event.note, "Moved to Street Meals");

    // The donor hears the decision, and the receiving coordinator is told the food is coming.
    const donorMessages = await messagesTo(users.donor, /^Ayesha Admin approved moving 2 kg/);
    assert.equal(donorMessages.length, 1);
    assert.match(donorMessages[0], /Street Meals/);
    const destinationMessages = await messagesTo(users.outreach, /^Hope Orphanage is sending you 2 kg/);
    assert.equal(destinationMessages.length, 1);
    assert.match(destinationMessages[0], /Chicken biryani/);

    // History still shows the delivered, accepted and wasted amounts; redirected is a part of the
    // outcome, not a separate history kind.
    const page = await history("", users.coordinator);
    assert.equal(page.status, 200, page.text);
    assert.equal(page.body.data.records[0].parts.redirected, 2);
    assert.equal(page.body.data.records[0].remaining, 1);
    assert.deepEqual(page.body.data.totals, [{ unit: "kg", records: 1, delivered: 20, accepted: 15, distributed: 0, wasted: 0 }]);
  });
});
