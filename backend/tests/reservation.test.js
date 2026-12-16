const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const Reservation = require("../models/Reservation");
const User = require("../models/User");
const Notification = require("../models/Notification");
const Pickup = require("../models/Pickup");
const Collector = require("../models/Collector");
const Delivery = require("../models/Delivery");
const foodListingRoutes = require("../routes/api/foodListingRoutes");
const foodRequestRoutes = require("../routes/api/foodRequestRoutes");
const reservationRoutes = require("../routes/api/reservationRoutes");
const pickupCoordinationRoutes = require("../routes/api/pickupCoordinationRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/food-listings", foodListingRoutes);
  app.use("/api/food-requests", foodRequestRoutes);
  app.use("/api/reservations", reservationRoutes);
  app.use("/api", pickupCoordinationRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

let mongod;
let server;
let base;

const HOPE = { _id: "64e000000000000000000001", name: "Hope Orphanage", role: "coordinator", coordinatorType: "orphanage", status: "active" };
const STREET = { _id: "64e000000000000000000002", name: "Street Kitchen", role: "coordinator", coordinatorType: "outreach", status: "active" };
const PENDING = { _id: "64e000000000000000000003", role: "coordinator", coordinatorType: "orphanage", status: "pending" };
const DONOR = { _id: "64e000000000000000000004", role: "donor", status: "active" };
const COLLECTOR_USER = { _id: "64e000000000000000000005", name: "Karim Collector", role: "collector", status: "active" };
const OTHER_COLLECTOR_USER = { _id: "64e000000000000000000006", name: "Rafiq Collector", role: "collector", status: "active" };

const HOUR = 60 * 60 * 1000;
const inHours = (n) => new Date(Date.now() + n * HOUR);
// `/api/pickups/assigned` lists only pickups scheduled for today in Dhaka. A window that is open
// now and closes 23 hours later keeps the default scheduled time at "now", so a test run after
// 23:00 no longer pushes the pickup into tomorrow.
const openTodayWindow = () => ({ pickupStart: inHours(-1), pickupEnd: inHours(23) });
const MIRPUR = { address: "Hope Orphanage, Road 3, Mirpur 10, Dhaka", lat: 23.8069, lon: 90.3687 };
const NEARBY = { address: "Road 7, Mirpur 2, Dhaka", lat: 23.8103, lon: 90.355 };

async function api(method, path, body, user) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}
const code = (res) => res.body && res.body.error && res.body.error.code;

const listing = (overrides = {}) => FoodListing.create({
  donor: DONOR._id,
  title: "Chicken biryani",
  quantity: 30,
  remainingQuantity: overrides.quantity ?? 30,
  unit: "kg",
  dietaryTags: ["halal"],
  pickupLocation: NEARBY,
  pickupStart: inHours(1),
  pickupEnd: inHours(6),
  ...overrides
});

const request = (user = HOPE, overrides = {}) => FoodRequest.create({
  coordinator: user._id,
  quantity: 100,
  unit: "kg",
  dietaryNeeds: ["halal"],
  location: MIRPUR,
  deadline: inHours(24),
  ...overrides
});

const reserve = (post, req, quantity, user = HOPE) =>
  api("POST", `/api/food-listings/${post._id}/reserve`, { requestId: String(req._id), quantity }, user);

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_reservation_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    FoodListing.deleteMany({}),
    FoodRequest.deleteMany({}),
    Reservation.deleteMany({}),
    Pickup.deleteMany({}),
    Collector.deleteMany({}),
    Delivery.deleteMany({})
  ]);
});

describe("#28 reserving", () => {
  test("reserving takes food off the post, adds it to the request, and updates both statuses", async () => {
    const post = await listing();
    const req = await request(HOPE, { quantity: 20 });
    const res = await reserve(post, req, 12);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.data.reservation.status, "active");
    assert.equal(res.body.data.listing.remainingQuantity, 18);
    assert.equal(res.body.data.listing.reservedQuantity, 12);
    assert.equal(res.body.data.listing.status, "partially_reserved");
    assert.equal(res.body.data.request.status, "matched");
    assert.equal(res.body.data.request.reservedQuantity, 12);
    assert.equal(res.body.data.request.stillNeeded, 8);

    const all = await reserve(post, await request(STREET, { quantity: 18 }), 18, STREET);
    assert.equal(all.status, 201);
    assert.equal(all.body.data.listing.remainingQuantity, 0);
    assert.equal(all.body.data.listing.status, "reserved");
  });

  test("only approved coordinators, for their own open request", async () => {
    const post = await listing();
    const req = await request();
    assert.equal((await api("POST", `/api/food-listings/${post._id}/reserve`, { requestId: String(req._id), quantity: 1 })).status, 401);
    assert.equal(code(await reserve(post, req, 1, DONOR)), "NOT_ALLOWED");
    assert.equal(code(await reserve(post, req, 1, PENDING)), "ACCOUNT_NOT_APPROVED");
    assert.equal(code(await reserve(post, req, 1, STREET)), "REQUEST_NOT_FOUND");

    await FoodRequest.updateOne({ _id: req._id }, { deadline: new Date(Date.now() - 1000) });
    assert.equal(code(await reserve(post, req, 1)), "REQUEST_CLOSED");
    assert.equal((await FoodListing.findById(post._id)).remainingQuantity, 30);
  });

  test("never more than what's left, and never more than the request needs", async () => {
    const post = await listing({ quantity: 10 });
    const req = await request(HOPE, { quantity: 50 });
    const res = await reserve(post, req, 11);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "NOT_ENOUGH_FOOD");
    assert.match(res.body.error.message, /only 10 kg left/);

    const small = await request(HOPE, { quantity: 4 });
    const tooMuch = await reserve(post, small, 5);
    assert.equal(tooMuch.body.error.code, "MORE_THAN_NEEDED");
    assert.match(tooMuch.body.error.message, /only needs 4 kg more/);

    assert.equal((await FoodListing.findById(post._id)).remainingQuantity, 10);
    assert.equal(await Reservation.countDocuments(), 0);
  });

  test("expired posts and unsuitable food can't be reserved", async () => {
    const req = await request();
    const expired = await listing({ pickupStart: inHours(-5), pickupEnd: inHours(-1) });
    assert.equal(code(await reserve(expired, req, 1)), "LISTING_EXPIRED");

    const notHalal = await listing({ dietaryTags: [] });
    const res = await reserve(notHalal, req, 1);
    assert.equal(res.body.error.code, "NOT_A_MATCH");
    assert.match(res.body.error.message, /dietary needs/);

    const plates = await listing({ unit: "plate", quantity: 40 });
    assert.equal(code(await reserve(plates, req, 1)), "NOT_A_MATCH");
    assert.equal(await Reservation.countDocuments(), 0);
  });

  test("bad input", async () => {
    const post = await listing();
    const req = await request();
    for (const body of [{}, { requestId: "abc", quantity: 1 }, { requestId: String(req._id), quantity: 0 }, { requestId: String(req._id), quantity: "5" }]) {
      const res = await api("POST", `/api/food-listings/${post._id}/reserve`, body, HOPE);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    const plates = await listing({ unit: "plate", quantity: 40, remainingQuantity: 40 });
    const plateReq = await request(HOPE, { unit: "plate", quantity: 40 });
    assert.match((await reserve(plates, plateReq, 2.5)).body.error.message, /whole number/);
  });

  test("grams on a kg request are counted in the request's unit", async () => {
    const post = await listing({ quantity: 5000, unit: "g" });
    const req = await request(HOPE, { quantity: 3 });
    const res = await reserve(post, req, 2500);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.reservation.requestQuantity, 2.5);
    assert.equal(res.body.data.request.stillNeeded, 0.5);
    assert.equal(res.body.data.listing.remainingQuantity, 2500);
  });

  test("decimals don't drift: 0.1 kg ten times empties a 1 kg post exactly", async () => {
    const post = await listing({ quantity: 1 });
    const req = await request();
    for (let i = 0; i < 10; i++) assert.equal((await reserve(post, req, 0.1)).status, 201);
    const saved = await FoodListing.findById(post._id);
    assert.equal(saved.remainingQuantity, 0);
    assert.equal(saved.status, "reserved");
    assert.equal((await FoodRequest.findById(req._id)).reservedQuantity, 1);
  });
});

describe("#28 two coordinators at the same moment", () => {
  test("10 reservations of 5 kg at once on a 30 kg post: exactly 6 succeed, never below 0", async () => {
    const post = await listing({ quantity: 30 });
    const requests = await Promise.all(Array.from({ length: 10 }, (_, i) => request(i % 2 ? STREET : HOPE, { quantity: 5 })));
    const results = await Promise.all(requests.map((req, i) => reserve(post, req, 5, i % 2 ? STREET : HOPE)));

    const ok = results.filter((r) => r.status === 201);
    assert.equal(ok.length, 6);
    for (const r of results.filter((x) => x.status !== 201)) assert.equal(r.body.error.code, "NOT_ENOUGH_FOOD");

    const saved = await FoodListing.findById(post._id);
    assert.equal(saved.remainingQuantity, 0);
    assert.equal(saved.status, "reserved");
    assert.equal(await Reservation.countDocuments({ status: "active" }), 6);
    // The 4 that failed gave back what they held on their request.
    assert.equal(await FoodRequest.countDocuments({ status: "matched", reservedQuantity: 5 }), 6);
    assert.equal(await FoodRequest.countDocuments({ status: "pending", reservedQuantity: 0 }), 4);
  });

  test("the same request can't be over-filled by reserving from two posts at once", async () => {
    const posts = await Promise.all(Array.from({ length: 6 }, () => listing({ quantity: 10 })));
    const req = await request(HOPE, { quantity: 20 });
    const results = await Promise.all(posts.map((post) => reserve(post, req, 10)));
    assert.equal(results.filter((r) => r.status === 201).length, 2);
    for (const r of results.filter((x) => x.status !== 201)) assert.equal(r.body.error.code, "MORE_THAN_NEEDED");
    assert.equal((await FoodRequest.findById(req._id)).reservedQuantity, 20);
    const left = (await FoodListing.find()).reduce((sum, p) => sum + p.remainingQuantity, 0);
    assert.equal(left, 40, "food taken only for the 2 reservations that succeeded");
  });

  test("a donor's edit read before a reservation can't overwrite it", async () => {
    const post = await listing();
    const req = await request();
    const [edit, res] = await Promise.all([
      api("PATCH", `/api/food-listings/${post._id}`, { quantity: 50 }, DONOR),
      reserve(post, req, 10)
    ]);
    assert.equal(res.status, 201);
    const saved = await FoodListing.findById(post._id);
    // Whichever came first, the 10 kg reservation is still counted: an edit can't wipe it out.
    assert.equal(saved.quantity - saved.remainingQuantity, 10);
    if (edit.status === 200) {
      assert.equal(saved.quantity, 50); // the edit came first
    } else {
      assert.equal(edit.status, 409); // the reservation came first, so the edit was refused
      assert.equal(saved.quantity, 30);
    }
  });
});

describe("#28 cancelling", () => {
  test("cancelling gives the food back once, and reopens the post and the request", async () => {
    const post = await listing();
    const req = await request(HOPE, { quantity: 20 });
    const { body } = await reserve(post, req, 20);
    const id = body.data.reservation._id;

    const res = await api("POST", `/api/reservations/${id}/cancel`, {}, HOPE);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.reservation.status, "cancelled");
    assert.equal(res.body.data.listing.remainingQuantity, 30);
    assert.equal(res.body.data.listing.status, "open");
    assert.equal(res.body.data.request.status, "pending");
    assert.equal(res.body.data.request.reservedQuantity, 0);

    assert.equal(code(await api("POST", `/api/reservations/${id}/cancel`, {}, HOPE)), "RESERVATION_CANCELLED");
    assert.equal((await FoodListing.findById(post._id)).remainingQuantity, 30);
  });

  test("cancelling the same reservation 5 times at once gives the food back only once", async () => {
    const post = await listing();
    const req = await request();
    const { body } = await reserve(post, req, 10);
    const results = await Promise.all(
      Array.from({ length: 5 }, () => api("POST", `/api/reservations/${body.data.reservation._id}/cancel`, {}, HOPE))
    );
    assert.equal(results.filter((r) => r.status === 200).length, 1);
    const saved = await FoodListing.findById(post._id);
    assert.equal(saved.remainingQuantity, 30);
    assert.equal(saved.status, "open");
  });

  test("one of two reservations cancelled leaves the post partly reserved and the request matched", async () => {
    const post = await listing();
    const req = await request();
    const first = await reserve(post, req, 10);
    await reserve(post, req, 5);
    const res = await api("POST", `/api/reservations/${first.body.data.reservation._id}/cancel`, {}, HOPE);
    assert.equal(res.body.data.listing.remainingQuantity, 25);
    assert.equal(res.body.data.listing.status, "partially_reserved");
    assert.equal(res.body.data.request.status, "matched");
    assert.equal(res.body.data.request.reservedQuantity, 5);
  });

  test("only the coordinator who reserved can cancel or see it", async () => {
    const post = await listing();
    const req = await request();
    const { body } = await reserve(post, req, 10);
    const id = body.data.reservation._id;
    assert.equal(code(await api("POST", `/api/reservations/${id}/cancel`, {}, STREET)), "RESERVATION_NOT_FOUND");

    const mine = await api("GET", `/api/reservations/mine?requestId=${req._id}`, undefined, HOPE);
    assert.equal(mine.body.count, 1);
    assert.equal(mine.body.data[0].listing.title, "Chicken biryani");
    assert.equal((await api("GET", "/api/reservations/mine", undefined, STREET)).body.count, 0);
    assert.equal((await api("GET", "/api/reservations/mine?status=cancelled", undefined, HOPE)).body.count, 0);
  });
});

describe("#83 pickups from reservations", () => {
  test("creates a pickup from the reservation, assigns a collector, and exposes only the collector's name to donors", async () => {
    const post = await listing();
    const req = await request(HOPE);
    const reserved = await reserve(post, req, 8);
    const reservationId = reserved.body.data.reservation._id;

    const created = await api("POST", `/api/reservations/${reservationId}/pickup`, {}, HOPE);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const pickup = created.body.data.pickup;
    assert.equal(pickup.reservation, reservationId);
    assert.equal(pickup.coordinator, HOPE._id);
    assert.equal(pickup.foodName, post.title);
    assert.equal(pickup.quantity, 8);
    assert.equal(pickup.unit, post.unit);
    assert.equal(pickup.pickupLocation, post.pickupLocation.address);
    assert.equal(pickup.destination, req.location.address);
    assert.ok(new Date(pickup.scheduledPickupTime) >= new Date(post.pickupStart));
    assert.ok(new Date(pickup.scheduledPickupTime) <= new Date(post.pickupEnd));
    assert.equal((await Reservation.findById(reservationId)).pickupLocked, true);

    const collector = await Collector.create({
      name: "Karim",
      phone: "01700000000",
      email: "karim@test.org",
      coordinator: HOPE._id
    });
    const assignment = await api("PATCH", `/api/pickups/${pickup._id}/assignment`, { collectorId: String(collector._id) }, HOPE);
    assert.equal(assignment.status, 200, JSON.stringify(assignment.body));
    assert.equal(assignment.body.data.pickup.status, "assigned");
    const saved = await Pickup.findById(pickup._id);
    assert.equal(saved.activity.at(-1).type, "assigned");
    assert.equal(String(saved.activity.at(-1).actor), HOPE._id);
    assert.equal(String(saved.activity.at(-1).collector), String(collector._id));

    const coordinatorView = await api("GET", `/api/reservations/mine?requestId=${req._id}`, undefined, HOPE);
    assert.equal(coordinatorView.body.data[0].pickup.collector.name, "Karim");
    assert.equal(coordinatorView.body.data[0].pickup.collector.phone, undefined);
    const donorView = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    const donorPickup = donorView.body.data[0].reservations[0].pickup;
    assert.equal(donorPickup.collector.name, "Karim");
    assert.equal(donorPickup.collector.phone, undefined);
  });

  test("enforces reservation ownership, donor pickup windows, a single active pickup, and safe cancellation", async () => {
    const post = await listing();
    const req = await request(HOPE);
    const reserved = await reserve(post, req, 4);
    const reservationId = reserved.body.data.reservation._id;

    assert.equal((await api("POST", `/api/reservations/${reservationId}/pickup`, {})).status, 401);
    assert.equal((await api("POST", `/api/reservations/${reservationId}/pickup`, {}, STREET)).status, 404);
    assert.equal(code(await api("POST", "/api/reservations/not-an-id/pickup", {}, HOPE)), "INVALID_ID");
    assert.equal((await api("POST", `/api/reservations/${reservationId}/pickup`, {
      scheduledPickupTime: inHours(10).toISOString()
    }, HOPE)).status, 400);

    const attempts = await Promise.all([
      api("POST", `/api/reservations/${reservationId}/pickup`, {}, HOPE),
      api("POST", `/api/reservations/${reservationId}/pickup`, {}, HOPE)
    ]);
    assert.equal(attempts.filter((result) => result.status === 201).length, 1);
    assert.equal(attempts.filter((result) => result.status === 409).length, 1);
    const pickupResult = attempts.find((result) => result.status === 201);
    const pickupId = pickupResult.body.data.pickup._id;
    assert.equal(await Pickup.countDocuments({ reservation: reservationId, active: true }), 1);
    assert.equal(code(await api("POST", `/api/reservations/${reservationId}/cancel`, {}, HOPE)), "PICKUP_EXISTS");

    const cancelledPickup = await api("PATCH", `/api/pickups/${pickupId}/status`, {
      status: "cancelled",
      reason: "Reschedule"
    }, HOPE);
    assert.equal(cancelledPickup.status, 200, JSON.stringify(cancelledPickup.body));
    assert.equal((await Reservation.findById(reservationId)).pickupLocked, false);
    assert.equal((await api("POST", `/api/reservations/${reservationId}/cancel`, {}, HOPE)).status, 200);
    assert.equal(code(await api("POST", `/api/reservations/${reservationId}/pickup`, {}, HOPE)), "RESERVATION_CANCELLED");
  });

  test("assignment is limited to the coordinator's eligible collectors and logs reassignment", async () => {
    const post = await listing();
    const req = await request(HOPE);
    const reserved = await reserve(post, req, 4);
    const { body } = await api("POST", `/api/reservations/${reserved.body.data.reservation._id}/pickup`, {}, HOPE);
    const pickupId = body.data.pickup._id;
    const own = await Collector.create([
      { name: "Karim", phone: "01700000001", email: "karim-1@test.org", coordinator: HOPE._id },
      { name: "Rafiq", phone: "01700000002", email: "karim-2@test.org", coordinator: HOPE._id },
      { name: "Other", phone: "01700000003", email: "other@test.org", coordinator: STREET._id },
      { name: "Off duty", phone: "01700000004", email: "off@test.org", coordinator: HOPE._id, availability: "off_duty" }
    ]);

    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/assignment`, { collectorId: String(own[2]._id) }, HOPE)), "COLLECTOR_NOT_FOUND");
    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/assignment`, { collectorId: String(own[3]._id) }, HOPE)), "COLLECTOR_NOT_ELIGIBLE");

    const first = await api("PATCH", `/api/pickups/${pickupId}/assignment`, { collectorId: String(own[0]._id) }, HOPE);
    assert.equal(first.status, 200);
    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/assignment`, { collectorId: String(own[1]._id) }, HOPE)), "REASSIGN_REQUIRED");
    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/assignment`, {
      collectorId: String(own[1]._id),
      expectedCollectorId: String(own[2]._id)
    }, HOPE)), "ASSIGNMENT_CHANGED");

    const reassigned = await api("PATCH", `/api/pickups/${pickupId}/assignment`, {
      collectorId: String(own[1]._id),
      expectedCollectorId: String(own[0]._id)
    }, HOPE);
    assert.equal(reassigned.status, 200);
    const saved = await Pickup.findById(pickupId);
    const event = saved.activity.at(-1);
    assert.equal(event.type, "reassigned");
    assert.equal(String(event.actor), HOPE._id);
    assert.equal(String(event.previousCollector), String(own[0]._id));
    assert.equal(String(event.collector), String(own[1]._id));
  });
});

describe("#84 collector pickup status", () => {
  test("collector sees only their pickups scheduled for today in Dhaka", async () => {
    const collector = await Collector.create({
      name: COLLECTOR_USER.name,
      phone: "01700000005",
      email: "karim-user@test.org",
      user: COLLECTOR_USER._id,
      coordinator: HOPE._id
    });
    const otherCollector = await Collector.create({
      name: OTHER_COLLECTOR_USER.name,
      phone: "01700000006",
      email: "rafiq-user@test.org",
      user: OTHER_COLLECTOR_USER._id,
      coordinator: HOPE._id
    });

    const todayPost = await listing(openTodayWindow());
    const todayRequest = await request(HOPE);
    const todayReservation = await reserve(todayPost, todayRequest, 5);
    const todayPickup = await api("POST", `/api/reservations/${todayReservation.body.data.reservation._id}/pickup`, {}, HOPE);
    await api("PATCH", `/api/pickups/${todayPickup.body.data.pickup._id}/assignment`, {
      collectorId: String(collector._id)
    }, HOPE);

    const laterPost = await listing({ pickupStart: inHours(25), pickupEnd: inHours(30) });
    const laterRequest = await request(HOPE, { deadline: inHours(48) });
    const laterReservation = await reserve(laterPost, laterRequest, 5);
    const laterPickup = await api("POST", `/api/reservations/${laterReservation.body.data.reservation._id}/pickup`, {}, HOPE);
    await api("PATCH", `/api/pickups/${laterPickup.body.data.pickup._id}/assignment`, {
      collectorId: String(collector._id)
    }, HOPE);

    const mine = await api("GET", "/api/pickups/assigned", undefined, COLLECTOR_USER);
    assert.equal(mine.status, 200, JSON.stringify(mine.body));
    assert.equal(mine.body.count, 1);
    assert.equal(String(mine.body.data[0]._id), String(todayPickup.body.data.pickup._id));
    assert.equal((await api("GET", "/api/pickups/assigned", undefined, OTHER_COLLECTOR_USER)).body.count, 0);
    assert.equal((await api("GET", "/api/pickups/assigned")).status, 401);
    assert.equal((await api("GET", "/api/pickups/assigned", undefined, HOPE)).status, 403);
  });

  test("collector status updates are owned, sequential, atomic, logged, and delivery completes the reservation", async () => {
    const collector = await Collector.create({
      name: COLLECTOR_USER.name,
      phone: "01700000005",
      email: "karim-user@test.org",
      user: COLLECTOR_USER._id,
      coordinator: HOPE._id
    });
    await Collector.create({
      name: OTHER_COLLECTOR_USER.name,
      phone: "01700000006",
      email: "rafiq-user@test.org",
      user: OTHER_COLLECTOR_USER._id,
      coordinator: HOPE._id
    });
    const post = await listing();
    const req = await request(HOPE);
    const reserved = await reserve(post, req, 5);
    const reservationId = reserved.body.data.reservation._id;
    const created = await api("POST", `/api/reservations/${reservationId}/pickup`, {}, HOPE);
    const pickupId = created.body.data.pickup._id;
    const assignment = await api("PATCH", `/api/pickups/${pickupId}/assignment`, {
      collectorId: String(collector._id)
    }, HOPE);
    assert.equal(assignment.status, 200);

    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/status`, { status: "delivered" }, COLLECTOR_USER)), "INVALID_TRANSITION");
    assert.equal((await api("PATCH", `/api/pickups/${pickupId}/status`, { status: "collected" }, OTHER_COLLECTOR_USER)).status, 404);
    assert.equal((await api("PATCH", `/api/pickups/${pickupId}/status`, { status: "collected" }, DONOR)).status, 403);
    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/status`, {
      status: "cancelled",
      reason: "Unable to deliver"
    }, COLLECTOR_USER)), "COLLECTOR_ACTION_NOT_ALLOWED");

    const collectAttempts = await Promise.all([
      api("PATCH", `/api/pickups/${pickupId}/status`, { status: "collected" }, COLLECTOR_USER),
      api("PATCH", `/api/pickups/${pickupId}/status`, { status: "collected" }, COLLECTOR_USER)
    ]);
    assert.equal(collectAttempts.filter((result) => result.status === 200).length, 1);
    assert.equal(collectAttempts.filter((result) => result.status === 409).length, 1);

    const inTransit = await api("PATCH", `/api/pickups/${pickupId}/status`, { status: "in_transit" }, COLLECTOR_USER);
    assert.equal(inTransit.status, 200);
    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/status`, { status: "collected" }, COLLECTOR_USER)), "INVALID_TRANSITION");
    const delivered = await api("PATCH", `/api/pickups/${pickupId}/status`, { status: "delivered" }, COLLECTOR_USER);
    assert.equal(delivered.status, 200, JSON.stringify(delivered.body));
    assert.equal((await Reservation.findById(reservationId)).status, "completed");
    assert.equal((await Pickup.findById(pickupId)).active, false);
    assert.equal(code(await api("PATCH", `/api/pickups/${pickupId}/status`, { status: "delivered" }, COLLECTOR_USER)), "INVALID_TRANSITION");

    const saved = await Pickup.findById(pickupId);
    const statuses = saved.activity.filter((event) => event.type === "status_changed");
    assert.deepEqual(statuses.map((event) => event.toStatus), ["collected", "in_transit", "delivered"]);
    assert.ok(statuses.every((event) => String(event.actor) === COLLECTOR_USER._id));
    assert.ok(statuses.every((event) => event.at instanceof Date && Number.isFinite(event.at.getTime())));

    const coordinatorView = await api("GET", `/api/reservations/mine?requestId=${req._id}`, undefined, HOPE);
    const donorView = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    const coordinatorTimeline = coordinatorView.body.data[0].pickup.activity;
    const donorTimeline = donorView.body.data[0].reservations[0].pickup.activity;
    assert.deepEqual(coordinatorTimeline.map((event) => event.toStatus).filter(Boolean), ["pending", "assigned", "collected", "in_transit", "delivered"]);
    assert.deepEqual(donorTimeline.map((event) => event.toStatus).filter(Boolean), ["pending", "assigned", "collected", "in_transit", "delivered"]);
    assert.equal(donorTimeline.find((event) => event.type === "assigned").collector, COLLECTOR_USER.name);
    assert.equal(JSON.stringify(donorTimeline).includes(collector.phone), false);
  });
});

describe("#85 pickup delays and cancellations", () => {
  async function ensureCollector(user = COLLECTOR_USER) {
    const existing = await Collector.findOne({ user: user._id });
    if (existing) return existing;
    return Collector.create({
      name: user.name,
      phone: user === COLLECTOR_USER ? "01700000005" : "01700000006",
      email: user === COLLECTOR_USER ? "karim-user@test.org" : "rafiq-user@test.org",
      user: user._id,
      coordinator: HOPE._id
    });
  }

  async function arrangePickup({ assign = true, quantity = 4, listing: listingOverrides = {} } = {}) {
    const post = await listing({ quantity: 10, ...listingOverrides });
    const req = await request(HOPE);
    const reserved = await reserve(post, req, quantity);
    const reservationId = reserved.body.data.reservation._id;
    const created = await api("POST", `/api/reservations/${reservationId}/pickup`, {}, HOPE);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const pickupId = created.body.data.pickup._id;
    if (assign) {
      const collector = await ensureCollector();
      const assigned = await api("PATCH", `/api/pickups/${pickupId}/assignment`, {
        collectorId: String(collector._id)
      }, HOPE);
      assert.equal(assigned.status, 200, JSON.stringify(assigned.body));
    }
    return { post, req, reservationId, pickupId };
  }

  test("a collector reports a delay on their own pickup, and both dashboards show it", async () => {
    const { post, req, pickupId } = await arrangePickup({ listing: openTodayWindow() });
    await ensureCollector(OTHER_COLLECTOR_USER);
    const revised = inHours(2);

    const reported = await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "Heavy traffic",
      revisedArrivalTime: revised.toISOString()
    }, COLLECTOR_USER);
    assert.equal(reported.status, 200, JSON.stringify(reported.body));
    assert.equal(reported.body.data.pickup.status, "assigned");
    assert.equal(reported.body.data.pickup.late, false);

    const saved = await Pickup.findById(pickupId);
    assert.equal(new Date(saved.revisedArrivalTime).getTime(), revised.getTime());
    const event = saved.activity.at(-1);
    assert.equal(event.type, "delay_reported");
    assert.equal(event.reason, "Heavy traffic");
    assert.equal(event.statusAtEvent, "assigned");
    assert.equal(String(event.actor), COLLECTOR_USER._id);
    assert.equal(new Date(event.revisedArrivalTime).getTime(), revised.getTime());

    const mine = await api("GET", "/api/pickups/assigned", undefined, COLLECTOR_USER);
    assert.equal(mine.body.data[0].late, false);
    assert.equal(new Date(mine.body.data[0].revisedArrivalTime).getTime(), revised.getTime());

    const coordinatorView = await api("GET", `/api/reservations/mine?requestId=${req._id}`, undefined, HOPE);
    const coordinatorPickup = coordinatorView.body.data[0].pickup;
    assert.equal(new Date(coordinatorPickup.revisedArrivalTime).getTime(), revised.getTime());
    assert.equal(coordinatorPickup.activity.at(-1).reason, "Heavy traffic");

    const donorView = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    const donorPost = donorView.body.data.find((postItem) => String(postItem._id) === String(post._id));
    const donorPickup = donorPost.reservations[0].pickup;
    assert.equal(donorPickup.activity.at(-1).type, "delay_reported");
    assert.equal(donorPickup.activity.at(-1).reason, "Heavy traffic");

    const later = inHours(3).toISOString();
    assert.equal((await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "x", revisedArrivalTime: later
    }, OTHER_COLLECTOR_USER)).status, 404);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "x", revisedArrivalTime: later
    }, DONOR)).status, 403);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/delay`, {
      revisedArrivalTime: later
    }, HOPE)).status, 400);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "x"
    }, HOPE)).status, 400);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "x", revisedArrivalTime: inHours(-1).toISOString()
    }, HOPE)).status, 400);
    assert.equal(code(await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "x", revisedArrivalTime: later, extra: true
    }, HOPE)), "VALIDATION_ERROR");

    const byCoordinator = await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "Collector called",
      revisedArrivalTime: later
    }, HOPE);
    assert.equal(byCoordinator.status, 200);

    const unassigned = await arrangePickup({ assign: false });
    assert.equal(code(await api("POST", `/api/pickups/${unassigned.pickupId}/delay`, {
      reason: "x", revisedArrivalTime: later
    }, HOPE)), "PICKUP_NOT_ACTIVE");

    await Pickup.updateOne({ _id: pickupId }, { $set: { status: "delivered", active: false } });
    assert.equal(code(await api("POST", `/api/pickups/${pickupId}/delay`, {
      reason: "x", revisedArrivalTime: later
    }, HOPE)), "PICKUP_NOT_ACTIVE");
  });

  test("a pickup still not collected after its window ends is late", async () => {
    const collector = await ensureCollector();
    const post = await listing({
      quantity: 2,
      pickupStart: inHours(-2),
      pickupEnd: inHours(-1)
    });
    const req = await request(HOPE);
    const reservation = await Reservation.create({
      listing: post._id,
      request: req._id,
      coordinator: HOPE._id,
      quantity: 2,
      unit: "kg",
      requestQuantity: 2,
      pickupLocked: true
    });
    const pickup = await Pickup.create({
      reservation: reservation._id,
      coordinator: HOPE._id,
      foodName: "Late biryani",
      quantity: 2,
      unit: "kg",
      pickupLocation: post.pickupLocation.address,
      destination: req.location.address,
      scheduledPickupTime: new Date(),
      pickupWindowStart: post.pickupStart,
      pickupWindowEnd: post.pickupEnd,
      collector: collector._id,
      status: "assigned"
    });

    const mine = await api("GET", "/api/pickups/assigned", undefined, COLLECTOR_USER);
    assert.equal(mine.body.data[0].late, true);
    const view = await api("GET", `/api/pickups/${pickup._id}`, undefined, HOPE);
    assert.equal(view.body.data.pickup.late, true);

    await Pickup.updateOne(
      { _id: pickup._id },
      { $set: { status: "delivered", active: false, deliveredAt: new Date() } }
    );
    const delivered = await api("GET", `/api/pickups/${pickup._id}`, undefined, HOPE);
    assert.equal(delivered.body.data.pickup.late, false);
  });

  test("cancelling a pickup cancels its reservation and returns the food exactly once", async () => {
    await Notification.deleteMany({ user: DONOR._id });
    const { post, req, reservationId, pickupId } = await arrangePickup();

    const cancelled = await api("POST", `/api/pickups/${pickupId}/cancel`, {
      reason: "Vehicle breakdown"
    }, HOPE);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.equal(cancelled.body.data.foodReturned, true);
    assert.match(cancelled.body.message, /back on the donor's post/);

    const savedPickup = await Pickup.findById(pickupId);
    assert.equal(savedPickup.status, "cancelled");
    assert.equal(savedPickup.active, false);
    assert.equal(savedPickup.cancellationReason, "Vehicle breakdown");
    assert.equal(savedPickup.activity.at(-1).type, "status_changed");
    assert.equal(savedPickup.activity.at(-1).toStatus, "cancelled");
    assert.equal(savedPickup.activity.at(-1).reason, "Vehicle breakdown");

    const savedReservation = await Reservation.findById(reservationId);
    assert.equal(savedReservation.status, "cancelled");
    assert.equal(savedReservation.pickupLocked, false);
    assert.ok(savedReservation.cancelledAt instanceof Date);

    const savedListing = await FoodListing.findById(post._id);
    assert.equal(savedListing.remainingQuantity, 10);
    assert.equal(savedListing.status, "open");
    const savedRequest = await FoodRequest.findById(req._id);
    assert.equal(savedRequest.reservedQuantity, 0);
    assert.equal(savedRequest.status, "pending");

    const notes = await Notification.find({ user: DONOR._id });
    assert.ok(notes.some((note) =>
      note.message.includes("cancelled the pickup")
      && note.message.includes("Vehicle breakdown")
      && note.message.includes("back on your post")
    ));

    assert.equal(code(await api("POST", `/api/pickups/${pickupId}/cancel`, {
      reason: "Again"
    }, HOPE)), "PICKUP_FINISHED");
  });

  test("five simultaneous cancellations return the food only once", async () => {
    const { post, req, pickupId } = await arrangePickup();
    const attempts = await Promise.all(Array.from({ length: 5 }, () =>
      api("POST", `/api/pickups/${pickupId}/cancel`, { reason: "Vehicle breakdown" }, HOPE)
    ));
    assert.equal(attempts.filter((result) => result.status === 200).length, 1);
    assert.equal(attempts.filter((result) => result.status === 409).length, 4);

    const savedListing = await FoodListing.findById(post._id);
    assert.equal(savedListing.remainingQuantity, 10);
    const savedRequest = await FoodRequest.findById(req._id);
    assert.equal(savedRequest.reservedQuantity, 0);
  });

  test("after the post's pickup window ends, cancelling does not return the food", async () => {
    await Notification.deleteMany({ user: DONOR._id });
    const { post, req, reservationId, pickupId } = await arrangePickup();
    await FoodListing.updateOne({ _id: post._id }, { $set: { pickupEnd: inHours(-1) } });

    const cancelled = await api("POST", `/api/pickups/${pickupId}/cancel`, {
      reason: "Vehicle breakdown"
    }, HOPE);
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.equal(cancelled.body.data.foodReturned, false);
    assert.match(cancelled.body.message, /not returned/);

    const savedListing = await FoodListing.findById(post._id);
    assert.equal(savedListing.remainingQuantity, 6);
    const savedReservation = await Reservation.findById(reservationId);
    assert.equal(savedReservation.status, "cancelled");
    const savedRequest = await FoodRequest.findById(req._id);
    assert.equal(savedRequest.reservedQuantity, 0);

    const notes = await Notification.find({ user: DONOR._id });
    assert.ok(notes.some((note) =>
      note.message.includes("window has ended") && note.message.includes("not returned")
    ));
  });

  test("only the coordinator who arranged the pickup can cancel it, and a reason is required", async () => {
    const { pickupId } = await arrangePickup();
    assert.equal((await api("POST", `/api/pickups/${pickupId}/cancel`, { reason: "x" })).status, 401);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/cancel`, { reason: "x" }, COLLECTOR_USER)).status, 403);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/cancel`, { reason: "x" }, DONOR)).status, 403);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/cancel`, { reason: "x" }, STREET)).status, 404);
    assert.equal((await api("POST", "/api/pickups/not-an-id/cancel", { reason: "x" }, HOPE)).status, 400);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/cancel`, {}, HOPE)).status, 400);
    assert.equal((await api("POST", `/api/pickups/${pickupId}/cancel`, {
      reason: "x", extra: true
    }, HOPE)).status, 400);

    const unassigned = await arrangePickup({ assign: false });
    const cancelled = await api("POST", `/api/pickups/${unassigned.pickupId}/cancel`, {
      reason: "No collector available"
    }, HOPE);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.foodReturned, true);
  });
});

describe("#28 what others see", () => {
  test("a matched request is locked (#26), and the post's reserved amount shows to the donor", async () => {
    const post = await listing();
    const req = await request();
    await reserve(post, req, 20);
    assert.equal(code(await api("PATCH", `/api/food-requests/${req._id}`, { quantity: 1 }, HOPE)), "REQUEST_MATCHED");
    assert.equal(code(await api("POST", `/api/food-listings/${post._id}/cancel`, {}, DONOR)), "LISTING_RESERVED");

    const mine = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    assert.equal(mine.body.data[0].reservedQuantity, 20);
    assert.equal(mine.body.data[0].remainingQuantity, 10);
  });

  test("matches use what the request still needs, and fully reserved posts disappear", async () => {
    const post = await listing({ quantity: 10 });
    const other = await listing({ title: "Rice", quantity: 30 });
    const req = await request(HOPE, { quantity: 20 });
    await reserve(post, req, 10);
    const matches = await api("GET", `/api/food-requests/${req._id}/matches`, undefined, HOPE);
    assert.deepEqual(matches.body.data.map((m) => m.listing.title), ["Rice"]);
    assert.match(matches.body.data[0].reasons[2], /^10 of 10 kg/);
    assert.equal(String(matches.body.data[0].listing._id), String(other._id));
  });
});

describe("#28 the donor is told, and both sides can get in touch", () => {
  beforeEach(async () => {
    await Promise.all([User.deleteMany({}), Notification.deleteMany({})]);
    await User.create([
      { _id: HOPE._id, name: "Hope Orphanage", email: "hope@test.org", passwordHash: "x", role: "coordinator", coordinatorType: "orphanage", status: "active" },
      { _id: DONOR._id, name: "Dhaka Food Donor", email: "donor@test.org", passwordHash: "x", role: "donor", status: "active" }
    ]);
  });
  const donorAlerts = async () => (await Notification.find({ user: DONOR._id }).sort({ createdAt: 1, _id: 1 })).map((n) => n.message);

  test("reserving puts a note under the donor's bell: who, how much, and what's left", async () => {
    const post = await listing();
    const req = await request(HOPE, { quantity: 20 });
    assert.equal((await reserve(post, req, 20)).status, 201);
    assert.deepEqual(await donorAlerts(), [
      'Hope Orphanage reserved 20 kg of your "Chicken biryani". 10 kg left. See who on your dashboard.'
    ]);
  });

  test("when all of it is reserved, and with counted units, the note says so", async () => {
    const post = await listing({ title: "Khichuri", quantity: 15, unit: "plate", dietaryTags: [] });
    const req = await request(HOPE, { quantity: 15, unit: "plate", dietaryNeeds: [] });
    assert.equal((await reserve(post, req, 15)).status, 201);
    assert.deepEqual(await donorAlerts(), ['Hope Orphanage reserved 15 plates of your "Khichuri". All of it is reserved now. See who on your dashboard.']);
  });

  test("cancelling tells the donor the food is back", async () => {
    const post = await listing();
    const req = await request(HOPE, { quantity: 20 });
    const reserved = await reserve(post, req, 5);
    await api("POST", `/api/reservations/${reserved.body.data.reservation._id}/cancel`, {}, HOPE);
    const alerts = await donorAlerts();
    assert.equal(alerts.length, 2);
    assert.equal(alerts[1], 'Hope Orphanage cancelled their reservation of 5 kg of your "Chicken biryani". The food is back on your post for others to reserve.');
  });

  test("a refused reservation sends no note", async () => {
    const post = await listing({ quantity: 10 });
    const req = await request(HOPE, { quantity: 50 });
    assert.equal(code(await reserve(post, req, 11)), "NOT_ENOUGH_FOOD");
    assert.deepEqual(await donorAlerts(), []);
  });

  test("the donor's posts list who reserved, with their email; cancelled ones drop off", async () => {
    const post = await listing();
    const req = await request(HOPE, { quantity: 20 });
    await reserve(post, req, 8);
    const second = await reserve(post, req, 2);
    await api("POST", `/api/reservations/${second.body.data.reservation._id}/cancel`, {}, HOPE);

    const mine = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    assert.equal(mine.status, 200);
    const [shown] = mine.body.data;
    assert.equal(shown.reservations.length, 1);
    assert.equal(shown.reservations[0].quantity, 8);
    assert.deepEqual(shown.reservations[0].coordinator, { name: "Hope Orphanage", email: "hope@test.org", coordinatorType: "orphanage" });
  });

  test("the coordinator's reservations show the donor's name and email", async () => {
    const post = await listing();
    const req = await request(HOPE, { quantity: 20 });
    await reserve(post, req, 8);
    const mine = await api("GET", `/api/reservations/mine?requestId=${req._id}`, undefined, HOPE);
    assert.deepEqual(mine.body.data[0].donor, { name: "Dhaka Food Donor", email: "donor@test.org" });
  });
});
