const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const Event = require("../models/Event");
const Pickup = require("../models/Pickup");
const foodListingRoutes = require("../routes/api/foodListingRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// Until login (#8, PR #31) is merged, the tests play the logged-in user:
// the X-Test-User header becomes req.user, the way the session middleware will set it.
function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/food-listings", foodListingRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

let mongod;
let server;
let base;

const DONOR = { _id: "64b000000000000000000001", role: "donor" };
const OTHER_DONOR = { _id: "64b000000000000000000002", role: "donor" };
const HOST = { _id: "64b000000000000000000003", role: "host" };
const OTHER_HOST = { _id: "64b000000000000000000006", role: "host" };
const VENDOR = { _id: "64b000000000000000000004", role: "vendor" };
const COORDINATOR = { _id: "64b000000000000000000005", role: "coordinator" };

const HOUR = 60 * 60 * 1000;
const inHours = (n) => new Date(Date.now() + n * HOUR).toISOString();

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
  return { status: res.status, body: json };
}

const code = (res) => res.body && res.body.error && res.body.error.code;

const newListing = (overrides = {}) => ({
  title: "Rice and beef curry",
  quantity: 12,
  unit: "kg",
  dietaryTags: ["Halal"],
  pickupLocation: { address: "House 12, Road 5, Gulshan, Dhaka", lat: 23.7925, lon: 90.4078 },
  pickupStart: inHours(1),
  pickupEnd: inHours(4),
  ...overrides
});

// A past event, completed by default, as the event model saves it.
const eventFor = (owner, overrides = {}) => Event.create({
  owner,
  title: "Wedding", eventType: "wedding", eventDate: new Date(Date.now() - 24 * HOUR), division: "Dhaka",
  venue: "Gulshan Club", guestCount: 200, budget: 100000, organizers: ["Rahim"],
  status: "completed",
  ...overrides
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_food_listing_test" });
  // #25's unique index on clientRequestId must exist before the double-submit test.
  await FoodListing.init();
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
  await Promise.all([FoodListing.deleteMany({}), Event.deleteMany({}), Reservation.deleteMany({}), Pickup.deleteMany({})]);
});

describe("#24 who can post", () => {
  test("logged out gets 401; vendors and coordinators get 403; donors can post", async () => {
    assert.equal((await api("POST", "/api/food-listings", newListing())).status, 401);
    assert.equal(code(await api("POST", "/api/food-listings", newListing(), VENDOR)), "NOT_ALLOWED");
    assert.equal((await api("POST", "/api/food-listings", newListing(), COORDINATOR)).status, 403);
    assert.equal((await api("POST", "/api/food-listings", newListing(), DONOR)).status, 201);
  });

  test("a host can only post leftovers from their own completed event", async () => {
    // A host without an event has no leftover food to share.
    assert.equal(code(await api("POST", "/api/food-listings", newListing(), HOST)), "EVENT_REQUIRED");

    // Someone else's event is not theirs to share.
    const otherEvent = await eventFor(OTHER_HOST._id);
    assert.equal(
      code(await api("POST", "/api/food-listings", newListing({ eventId: String(otherEvent._id) }), HOST)),
      "NOT_YOUR_EVENT"
    );

    // Their own event, but it hasn't happened yet / isn't completed.
    const draft = await eventFor(HOST._id, { status: "draft" });
    assert.equal(
      code(await api("POST", "/api/food-listings", newListing({ eventId: String(draft._id) }), HOST)),
      "EVENT_NOT_COMPLETED"
    );

    // Their own completed event works.
    const completed = await eventFor(HOST._id);
    const res = await api("POST", "/api/food-listings", newListing({ eventId: String(completed._id) }), HOST);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.eventId, String(completed._id));
  });
});

describe("#24 create", () => {
  test("saves the post with the shared dietary tags, the donor from the login, and remaining = quantity", async () => {
    const res = await api("POST", "/api/food-listings", newListing({ dietaryTags: ["Halal", " gluten free "] }), DONOR);
    assert.equal(res.status, 201);
    const post = res.body.data;
    assert.equal(post.donor, DONOR._id);
    assert.deepEqual(post.dietaryTags, ["halal", "gluten_free"]);
    assert.equal(post.remainingQuantity, 12);
    assert.equal(post.reservedQuantity, 0);
    assert.equal(post.status, "open");
    assert.equal(post.pickupLocation.lat, 23.7925);
  });

  test("the donor can't be set from the body", async () => {
    const res = await api("POST", "/api/food-listings", { ...newListing(), donor: OTHER_DONOR._id }, DONOR);
    assert.equal(res.status, 400);
  });

  test("rejects bad input", async () => {
    const bad = [
      { title: "" },
      { quantity: 0 },
      { quantity: -3 },
      { unit: "bucket" },
      { unit: "plate", quantity: 2.5 }, // counted units must be whole numbers
      { dietaryTags: ["keto"] },
      { pickupLocation: { address: "Gulshan, Dhaka" } }, // no lat/lon
      { pickupEnd: inHours(-1), pickupStart: inHours(-3) }, // already over
      { pickupStart: inHours(5), pickupEnd: inHours(4) }, // ends before it starts
      { pickupStart: inHours(1), pickupEnd: inHours(100) } // longer than 72 hours
    ];
    for (const overrides of bad) {
      const res = await api("POST", "/api/food-listings", newListing(overrides), DONOR);
      assert.equal(res.status, 400, `should reject ${JSON.stringify(overrides)}`);
    }
    assert.equal(await FoodListing.countDocuments(), 0);
  });

  test("kg can have decimals; an eventId must point to a real event", async () => {
    assert.equal((await api("POST", "/api/food-listings", newListing({ quantity: 2.5 }), DONOR)).status, 201);
    assert.equal(code(await api("POST", "/api/food-listings", newListing({ eventId: "64b0000000000000000000ff" }), HOST)), "EVENT_NOT_FOUND");

    const event = await eventFor(HOST._id);
    const res = await api("POST", "/api/food-listings", newListing({ eventId: String(event._id) }), HOST);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.eventId, String(event._id));
  });

  test("a donor can't attach an event they don't own", async () => {
    const event = await eventFor(HOST._id);
    assert.equal(
      code(await api("POST", "/api/food-listings", newListing({ eventId: String(event._id) }), DONOR)),
      "NOT_YOUR_EVENT"
    );
  });
});

describe("#24 list and view", () => {
  test("/mine lists only my posts, newest first, and filters by status", async () => {
    await api("POST", "/api/food-listings", newListing({ title: "First" }), DONOR);
    await api("POST", "/api/food-listings", newListing({ title: "Second" }), DONOR);
    await api("POST", "/api/food-listings", newListing({ title: "Not mine" }), OTHER_DONOR);

    const mine = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    assert.deepEqual(mine.body.data.map((l) => l.title), ["Second", "First"]);

    const cancelled = await api("GET", "/api/food-listings/mine?status=cancelled", undefined, DONOR);
    assert.equal(cancelled.body.count, 0);
    assert.equal((await api("GET", "/api/food-listings/mine?status=nonsense", undefined, DONOR)).status, 400);
  });

  test("any logged-in user can view a post; a bad or unknown id is 400 / 404", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    assert.equal((await api("GET", `/api/food-listings/${id}`, undefined, COORDINATOR)).status, 200);
    assert.equal((await api("GET", `/api/food-listings/${id}`)).status, 401);
    assert.equal((await api("GET", "/api/food-listings/not-an-id", undefined, DONOR)).status, 400);
    assert.equal(code(await api("GET", "/api/food-listings/64b0000000000000000000ff", undefined, DONOR)), "LISTING_NOT_FOUND");
  });
});

describe("#24 expired posts close by themselves", () => {
  test("once the pickup window ends the post shows as expired and can't be edited or cancelled", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    // Move the window into the past, as if time passed.
    await FoodListing.updateOne({ _id: id }, { pickupStart: new Date(Date.now() - 5 * HOUR), pickupEnd: new Date(Date.now() - HOUR) });

    const view = await api("GET", `/api/food-listings/${id}`, undefined, DONOR);
    assert.equal(view.body.data.status, "expired");
    const expired = await api("GET", "/api/food-listings/mine?status=expired", undefined, DONOR);
    assert.equal(expired.body.count, 1);

    assert.equal(code(await api("PATCH", `/api/food-listings/${id}`, { quantity: 5 }, DONOR)), "LISTING_EXPIRED");
    assert.equal(code(await api("POST", `/api/food-listings/${id}/cancel`, {}, DONOR)), "LISTING_EXPIRED");
  });
});

describe("#24 edit and cancel an unreserved post", () => {
  test("the donor can edit; quantity changes reset what's left", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    const res = await api("PATCH", `/api/food-listings/${id}`, { quantity: 8, dietaryTags: ["halal", "nut free"] }, DONOR);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.quantity, 8);
    assert.equal(res.body.data.remainingQuantity, 8);
    assert.deepEqual(res.body.data.dietaryTags, ["halal", "nut_free"]);
  });

  test("edits are checked against the rest of the post", async () => {
    const created = await api("POST", "/api/food-listings", newListing({ unit: "kg", quantity: 2.5 }), DONOR);
    const id = created.body.data._id;
    // 2.5 is fine for kg, but not for plates.
    assert.equal((await api("PATCH", `/api/food-listings/${id}`, { unit: "plate" }, DONOR)).status, 400);
    assert.equal((await api("PATCH", `/api/food-listings/${id}`, { pickupEnd: inHours(0.5) }, DONOR)).status, 400);
    assert.equal((await api("PATCH", `/api/food-listings/${id}`, {}, DONOR)).status, 400);
    assert.equal((await api("PATCH", `/api/food-listings/${id}`, { eventId: "64b0000000000000000000ff" }, DONOR)).status, 400);
  });

  test("only the donor who posted it can edit or cancel", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    assert.equal(code(await api("PATCH", `/api/food-listings/${id}`, { quantity: 5 }, OTHER_DONOR)), "NOT_YOUR_LISTING");
    assert.equal(code(await api("POST", `/api/food-listings/${id}/cancel`, {}, OTHER_DONOR)), "NOT_YOUR_LISTING");
  });

  test("cancel works once, with a reason", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    const res = await api("POST", `/api/food-listings/${id}/cancel`, { reason: "Food went to a neighbour" }, DONOR);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "cancelled");
    assert.equal(res.body.data.cancelReason, "Food went to a neighbour");
    assert.equal(code(await api("POST", `/api/food-listings/${id}/cancel`, {}, DONOR)), "LISTING_CANCELLED");
    assert.equal(code(await api("PATCH", `/api/food-listings/${id}`, { quantity: 5 }, DONOR)), "LISTING_CANCELLED");
  });

  test("once any food is reserved, the post can't be edited or cancelled", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    // Reserve 2 kg the way #28 will (one atomic step).
    await FoodListing.updateOne({ _id: id }, { $inc: { remainingQuantity: -2 }, $set: { status: "partially_reserved" } });

    assert.equal(code(await api("PATCH", `/api/food-listings/${id}`, { quantity: 20 }, DONOR)), "LISTING_RESERVED");
    assert.equal(code(await api("POST", `/api/food-listings/${id}/cancel`, {}, DONOR)), "LISTING_RESERVED");
    const view = await api("GET", `/api/food-listings/${id}`, undefined, DONOR);
    assert.equal(view.body.data.reservedQuantity, 2);
    assert.equal(view.body.data.remainingQuantity, 10);
  });
});

describe("#24 delete a post", () => {
  test("the donor can delete a post nobody reserved, and it is gone", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    const res = await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR);
    assert.equal(res.status, 200);
    assert.equal(res.body.data._id, id);
    assert.equal(await FoodListing.countDocuments({ _id: id }), 0);
    assert.equal(code(await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR)), "LISTING_NOT_FOUND");
  });

  test("cancelled and expired posts can be deleted too", async () => {
    const cancelled = await api("POST", "/api/food-listings", newListing(), DONOR);
    await api("POST", `/api/food-listings/${cancelled.body.data._id}/cancel`, {}, DONOR);
    assert.equal((await api("DELETE", `/api/food-listings/${cancelled.body.data._id}`, undefined, DONOR)).status, 200);

    const expired = await api("POST", "/api/food-listings", newListing({ title: "Old dal" }), DONOR);
    await FoodListing.updateOne({ _id: expired.body.data._id }, { pickupEnd: new Date(Date.now() - HOUR) });
    assert.equal((await api("DELETE", `/api/food-listings/${expired.body.data._id}`, undefined, DONOR)).status, 200);
  });

  test("only the donor who posted it can delete it; coordinators and vendors can't", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    assert.equal(code(await api("DELETE", `/api/food-listings/${id}`, undefined, OTHER_DONOR)), "NOT_YOUR_LISTING");
    assert.equal((await api("DELETE", `/api/food-listings/${id}`, undefined, COORDINATOR)).status, 403);
    assert.equal((await api("DELETE", `/api/food-listings/${id}`, undefined, VENDOR)).status, 403);
    assert.equal((await api("DELETE", `/api/food-listings/${id}`, undefined)).status, 401);
    assert.equal(code(await api("DELETE", "/api/food-listings/not-an-id", undefined, DONOR)), "INVALID_ID");
    assert.equal(await FoodListing.countDocuments({ _id: id }), 1);
  });

  test("a post with food reserved now can't be deleted", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    await FoodListing.updateOne({ _id: id }, { $inc: { remainingQuantity: -2 }, $set: { status: "partially_reserved" } });
    assert.equal(code(await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR)), "LISTING_HAS_RESERVATIONS");
    assert.equal(await FoodListing.countDocuments({ _id: id }), 1);
  });

  test("a post that was reserved once (reservation later cancelled) is kept for the coordinator's history", async () => {
    const created = await api("POST", "/api/food-listings", newListing(), DONOR);
    const id = created.body.data._id;
    await Reservation.create({
      listing: id, request: "64b0000000000000000000aa", coordinator: COORDINATOR._id,
      quantity: 2, unit: "kg", requestQuantity: 2, status: "cancelled"
    });
    assert.equal(code(await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR)), "LISTING_HAS_RESERVATIONS");
    assert.equal(await FoodListing.countDocuments({ _id: id }), 1);
  });
});

// A post someone reserved, whose pickup window has ended, with an optional pickup of that food.
async function reservedAndEnded({ pickupStatus } = {}) {
  const created = await api("POST", "/api/food-listings", newListing(), DONOR);
  const id = created.body.data._id;
  await FoodListing.updateOne(
    { _id: id },
    { $inc: { remainingQuantity: -2 }, $set: { status: "partially_reserved", pickupStart: new Date(Date.now() - 4 * HOUR), pickupEnd: new Date(Date.now() - HOUR) } }
  );
  const reservation = await Reservation.create({
    listing: id, request: "64b0000000000000000000aa", coordinator: COORDINATOR._id,
    quantity: 2, unit: "kg", requestQuantity: 2, status: pickupStatus === "delivered" ? "completed" : "active"
  });
  if (pickupStatus) {
    await Pickup.create({
      reservation: reservation._id, coordinator: COORDINATOR._id, foodName: "Rice and beef curry", quantity: 2, unit: "kg",
      pickupLocation: "House 12, Road 5, Gulshan, Dhaka", destination: "Hope Orphanage", scheduledPickupTime: new Date(Date.now() - 2 * HOUR),
      status: pickupStatus
    });
  }
  return id;
}

describe("#24 delete a reserved post after its pickup window ended", () => {
  test("it leaves the donor's list, but the record stays for the coordinator", async () => {
    const id = await reservedAndEnded();
    const before = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    assert.equal(before.body.data.find((post) => post._id === id).canDelete, true);

    const res = await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR);
    assert.equal(res.status, 200);
    assert.equal(res.body.message, "Food post deleted.");
    const kept = await FoodListing.findById(id);
    assert.ok(kept, "the record is kept");
    assert.ok(kept.hiddenAt instanceof Date);
    assert.equal(await Reservation.countDocuments({ listing: id }), 1);

    const after = await api("GET", "/api/food-listings/mine", undefined, DONOR);
    assert.equal(after.body.data.some((post) => post._id === id), false);
    assert.equal(code(await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR)), "LISTING_NOT_FOUND");
  });

  test("a delivered pickup doesn't stop it, and a cancelled reservation counts as reserved once", async () => {
    const delivered = await reservedAndEnded({ pickupStatus: "delivered" });
    assert.equal((await api("DELETE", `/api/food-listings/${delivered}`, undefined, DONOR)).status, 200);

    const created = await api("POST", "/api/food-listings", newListing({ title: "Old dal" }), DONOR);
    const id = created.body.data._id;
    await Reservation.create({
      listing: id, request: "64b0000000000000000000aa", coordinator: COORDINATOR._id,
      quantity: 2, unit: "kg", requestQuantity: 2, status: "cancelled"
    });
    await FoodListing.updateOne({ _id: id }, { pickupStart: new Date(Date.now() - 4 * HOUR), pickupEnd: new Date(Date.now() - HOUR) });
    assert.equal((await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR)).status, 200);
    assert.ok((await FoodListing.findById(id)).hiddenAt);
  });

  test("not while a pickup of the food is still on its way", async () => {
    for (const pickupStatus of ["pending", "assigned", "collected", "in_transit"]) {
      const id = await reservedAndEnded({ pickupStatus });
      const mine = await api("GET", "/api/food-listings/mine", undefined, DONOR);
      assert.equal(mine.body.data.find((post) => post._id === id).canDelete, false, pickupStatus);
      assert.equal(code(await api("DELETE", `/api/food-listings/${id}`, undefined, DONOR)), "PICKUP_UNDER_WAY", pickupStatus);
      assert.equal((await FoodListing.findById(id)).hiddenAt, null);
    }
  });

  test("only the donor who posted it", async () => {
    const id = await reservedAndEnded();
    assert.equal(code(await api("DELETE", `/api/food-listings/${id}`, undefined, OTHER_DONOR)), "NOT_YOUR_LISTING");
    assert.equal((await FoodListing.findById(id)).hiddenAt, null);
  });
});

describe("#25 duplicate listings", () => {
  test("the same donor, food, amount and an overlapping window is a duplicate", async () => {
    const first = await api("POST", "/api/food-listings", newListing(), DONOR);
    assert.equal(first.status, 201);

    const res = await api("POST", "/api/food-listings", newListing({
      title: "  RICE AND BEEF CURRY ",
      pickupStart: inHours(2),
      pickupEnd: inHours(5)
    }), DONOR);
    assert.equal(res.status, 409);
    assert.equal(code(res), "DUPLICATE_LISTING");
    assert.match(res.body.error.message, /^Looks like a duplicate of your post/);
    assert.equal(res.body.error.duplicate._id, first.body.data._id);
    assert.equal(await FoodListing.countDocuments(), 1);
  });

  test("Post anyway saves the second post", async () => {
    await api("POST", "/api/food-listings", newListing(), DONOR);
    const res = await api("POST", "/api/food-listings", { ...newListing(), confirmDuplicate: true }, DONOR);
    assert.equal(res.status, 201);
    assert.equal(await FoodListing.countDocuments(), 2);
  });

  test("only the same donor is compared", async () => {
    assert.equal((await api("POST", "/api/food-listings", newListing(), DONOR)).status, 201);
    assert.equal((await api("POST", "/api/food-listings", newListing(), OTHER_DONOR)).status, 201);
  });

  test("a different food, amount, unit or a non-overlapping window is not a duplicate", async () => {
    await api("POST", "/api/food-listings", newListing(), DONOR);
    const different = [
      { title: "Chicken biryani" },
      { quantity: 10 },
      { unit: "plate", quantity: 12 },
      { pickupStart: inHours(4), pickupEnd: inHours(6) } // touches at 4, no overlap
    ];
    for (const overrides of different) {
      const res = await api("POST", "/api/food-listings", newListing(overrides), DONOR);
      assert.equal(res.status, 201, `should allow ${JSON.stringify(overrides)}`);
    }
  });

  test("touching windows don't overlap, but overlapping windows do", async () => {
    const base = Date.now() + HOUR;
    const at = (hours) => new Date(base + hours * HOUR).toISOString();
    await api("POST", "/api/food-listings", newListing({ pickupStart: at(0), pickupEnd: at(2) }), DONOR);

    // 2-3 starts exactly when the first ends.
    const touching = await api("POST", "/api/food-listings", newListing({ pickupStart: at(2), pickupEnd: at(3) }), DONOR);
    assert.equal(touching.status, 201);
    // 1-2 overlaps the first window.
    const overlapping = await api("POST", "/api/food-listings", newListing({ pickupStart: at(1), pickupEnd: at(2) }), DONOR);
    assert.equal(overlapping.status, 409);
  });

  test("expired and cancelled posts are not duplicates", async () => {
    const first = await api("POST", "/api/food-listings", newListing(), DONOR);
    await FoodListing.updateOne({ _id: first.body.data._id }, {
      pickupStart: new Date(Date.now() - 5 * HOUR),
      pickupEnd: new Date(Date.now() - HOUR)
    });
    const second = await api("POST", "/api/food-listings", newListing(), DONOR);
    assert.equal(second.status, 201);

    await api("POST", `/api/food-listings/${second.body.data._id}/cancel`, {}, DONOR);
    const third = await api("POST", "/api/food-listings", newListing(), DONOR);
    assert.equal(third.status, 201);
  });

  test("the same clientRequestId twice returns the first post", async () => {
    const body = newListing({ clientRequestId: "form-retry-1" });
    const first = await api("POST", "/api/food-listings", body, DONOR);
    const again = await api("POST", "/api/food-listings", { ...body, title: "Changed title" }, DONOR);
    assert.equal(again.status, 201);
    assert.equal(again.body.data._id, first.body.data._id);
    assert.equal(again.body.data.title, "Rice and beef curry");
    assert.equal(await FoodListing.countDocuments(), 1);
  });

  test("the same clientRequestId from another donor is a separate post", async () => {
    const body = newListing({ clientRequestId: "same-id-different-donor" });
    assert.equal((await api("POST", "/api/food-listings", body, DONOR)).status, 201);
    assert.equal((await api("POST", "/api/food-listings", body, OTHER_DONOR)).status, 201);
    assert.equal(await FoodListing.countDocuments(), 2);
  });

  test("5 requests at once with the same clientRequestId create exactly one listing", async () => {
    const body = newListing({ clientRequestId: "form-double-click-1" });
    const results = await Promise.all(Array.from({ length: 5 }, () => api("POST", "/api/food-listings", body, DONOR)));
    assert.deepEqual(results.map((res) => res.status), [201, 201, 201, 201, 201]);
    assert.equal(new Set(results.map((res) => res.body.data._id)).size, 1);
    assert.equal(await FoodListing.countDocuments(), 1);
  });

  test("confirmDuplicate must be true or false", async () => {
    const res = await api("POST", "/api/food-listings", { ...newListing(), confirmDuplicate: "yes" }, DONOR);
    assert.equal(res.status, 400);
  });
});
