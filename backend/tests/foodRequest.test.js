const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const FoodRequest = require("../models/FoodRequest");
const User = require("../models/User");
const foodRequestRoutes = require("../routes/api/foodRequestRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const FoodListing = require("../models/FoodListing");
const { seedFoodAccounts, seedDemoFoodPost } = require("../scripts/seedFood");

// The tests play the logged-in user: the X-Test-User header becomes req.user,
// the way the session middleware (#8) sets it.
function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/food-requests", foodRequestRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

let mongod;
let server;
let base;

const HOPE = { _id: "64c000000000000000000001", role: "coordinator", coordinatorType: "orphanage", status: "active" };
const STREET = { _id: "64c000000000000000000002", role: "coordinator", coordinatorType: "outreach", status: "active" };
const PENDING = { _id: "64c000000000000000000003", role: "coordinator", coordinatorType: "orphanage", status: "pending" };
const REJECTED = { _id: "64c000000000000000000004", role: "coordinator", coordinatorType: "orphanage", status: "rejected" };
const DONOR = { _id: "64c000000000000000000005", role: "donor", status: "active" };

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

const newRequest = (overrides = {}) => ({
  quantity: 20,
  unit: "kg",
  dietaryNeeds: ["Halal"],
  location: { address: "Hope Orphanage, Road 3, Mirpur 10, Dhaka", lat: 23.8069, lon: 90.3687 },
  deadline: inHours(24),
  peopleToServe: 60,
  notes: "Lunch for the children",
  ...overrides
});

async function createRequest(user = HOPE, overrides = {}) {
  const res = await api("POST", "/api/food-requests", newRequest(overrides), user);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_food_request_test" });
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
  await Promise.all([FoodRequest.deleteMany({}), User.deleteMany({}), FoodListing.deleteMany({})]);
});

describe("#26 who can request food", () => {
  test("logged out gets 401; donors 403; pending and rejected coordinators get ACCOUNT_NOT_APPROVED", async () => {
    assert.equal((await api("POST", "/api/food-requests", newRequest())).status, 401);
    assert.equal(code(await api("POST", "/api/food-requests", newRequest(), DONOR)), "NOT_ALLOWED");

    const pending = await api("POST", "/api/food-requests", newRequest(), PENDING);
    assert.equal(pending.status, 403);
    assert.equal(pending.body.error.code, "ACCOUNT_NOT_APPROVED");
    assert.match(pending.body.error.message, /waiting for admin approval/);

    const rejected = await api("POST", "/api/food-requests", newRequest(), REJECTED);
    assert.equal(rejected.status, 403);
    assert.match(rejected.body.error.message, /wasn't approved/);

    // A pending coordinator can't read requests either.
    assert.equal((await api("GET", "/api/food-requests/mine", undefined, PENDING)).status, 403);
    assert.equal(await FoodRequest.countDocuments(), 0);
  });

  test("an approved coordinator can create a request", async () => {
    const res = await api("POST", "/api/food-requests", newRequest(), HOPE);
    assert.equal(res.status, 201);
  });
});

describe("#26 create", () => {
  test("saves the request with the shared dietary tags, lat/lon, and the coordinator from the login", async () => {
    const request = await createRequest(HOPE, { dietaryNeeds: ["Halal", " nut free "] });
    assert.equal(request.coordinator, HOPE._id);
    assert.deepEqual(request.dietaryNeeds, ["halal", "nut_free"]);
    assert.equal(request.status, "pending");
    assert.equal(request.location.lat, 23.8069);
    assert.equal(request.location.lon, 90.3687);
    assert.equal(request.peopleToServe, 60);
  });

  test("the coordinator can't be set from the body", async () => {
    const res = await api("POST", "/api/food-requests", { ...newRequest(), coordinator: STREET._id }, HOPE);
    assert.equal(res.status, 400);
    assert.match(res.body.error.message, /logged-in user/);
  });

  test("rejects bad input", async () => {
    const bad = [
      [{ quantity: 0 }, /quantity must be greater than 0/],
      [{ quantity: -5 }, /quantity/],
      [{ quantity: "20" }, /quantity must be a number/],
      [{ unit: "bucket" }, /unit must be one of/],
      [{ quantity: 2.5, unit: "plate" }, /whole number for 'plate'/],
      [{ dietaryNeeds: ["paleo"] }, /Unknown dietary need/],
      [{ dietaryNeeds: "halal" }, /dietaryNeeds must be a list/],
      [{ location: undefined }, /location is required/],
      [{ location: { address: "Mirpur 10, Dhaka", lat: 23.8 } }, /location: lon is required/],
      [{ location: { address: "Mirpur 10, Dhaka", lat: 123, lon: 90 } }, /lat must be between/],
      [{ deadline: undefined }, /deadline is required/],
      [{ deadline: "tomorrow" }, /deadline must be a valid date/],
      [{ deadline: inHours(-1) }, /deadline must be in the future/],
      [{ deadline: inHours(31 * 24) }, /at most 30 days/],
      [{ peopleToServe: 2.5 }, /peopleToServe must be a whole number/],
      [{ notes: "x".repeat(501) }, /notes must be/]
    ];
    for (const [overrides, message] of bad) {
      const res = await api("POST", "/api/food-requests", newRequest(overrides), HOPE);
      assert.equal(res.status, 400, `${JSON.stringify(overrides)} should be rejected`);
      assert.match(res.body.error.message, message);
    }
    assert.equal(await FoodRequest.countDocuments(), 0);
  });

  test("kg can have decimals and the optional fields can be left out", async () => {
    const res = await api("POST", "/api/food-requests", {
      quantity: 7.5, unit: "kg", location: newRequest().location, deadline: inHours(5)
    }, HOPE);
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.data.dietaryNeeds, []);
    assert.equal(res.body.data.peopleToServe, null);
    assert.equal(res.body.data.notes, "");
  });
});

describe("#26 coordinators only see their own requests", () => {
  test("/mine lists only my requests, newest first, and filters by status", async () => {
    const first = await createRequest(HOPE);
    const second = await createRequest(HOPE, { quantity: 5 });
    await createRequest(STREET);
    await api("POST", `/api/food-requests/${first._id}/cancel`, {}, HOPE);

    const mine = await api("GET", "/api/food-requests/mine", undefined, HOPE);
    assert.equal(mine.status, 200);
    assert.deepEqual(mine.body.data.map((r) => r._id), [second._id, first._id]);

    const pending = await api("GET", "/api/food-requests/mine?status=pending", undefined, HOPE);
    assert.deepEqual(pending.body.data.map((r) => r._id), [second._id]);
    assert.equal((await api("GET", "/api/food-requests/mine?status=nope", undefined, HOPE)).status, 400);
  });

  test("someone else's request is 404 to view, edit or cancel, like a missing one", async () => {
    const theirs = await createRequest(STREET);
    assert.equal(code(await api("GET", `/api/food-requests/${theirs._id}`, undefined, HOPE)), "REQUEST_NOT_FOUND");
    assert.equal(code(await api("PATCH", `/api/food-requests/${theirs._id}`, { quantity: 1 }, HOPE)), "REQUEST_NOT_FOUND");
    assert.equal(code(await api("POST", `/api/food-requests/${theirs._id}/cancel`, {}, HOPE)), "REQUEST_NOT_FOUND");
    assert.equal((await FoodRequest.findById(theirs._id)).status, "pending");

    assert.equal((await api("GET", `/api/food-requests/${theirs._id}`, undefined, STREET)).status, 200);
    assert.equal(code(await api("GET", "/api/food-requests/abc", undefined, HOPE)), "INVALID_ID");
    assert.equal((await api("GET", `/api/food-requests/${new mongoose.Types.ObjectId()}`, undefined, HOPE)).status, 404);
  });
});

describe("#26 edit and cancel only while pending", () => {
  test("a pending request can be edited, checked against the rest of the request", async () => {
    const request = await createRequest(HOPE);
    const res = await api("PATCH", `/api/food-requests/${request._id}`, { quantity: 25, dietaryNeeds: [], peopleToServe: null }, HOPE);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.quantity, 25);
    assert.deepEqual(res.body.data.dietaryNeeds, []);
    assert.equal(res.body.data.peopleToServe, null);

    // Changing only the unit to a counted one makes 25.5 invalid.
    await api("PATCH", `/api/food-requests/${request._id}`, { quantity: 25.5 }, HOPE);
    const bad = await api("PATCH", `/api/food-requests/${request._id}`, { unit: "plate" }, HOPE);
    assert.equal(bad.status, 400);
    assert.match(bad.body.error.message, /whole number/);

    assert.equal((await api("PATCH", `/api/food-requests/${request._id}`, {}, HOPE)).status, 400);
    assert.match((await api("PATCH", `/api/food-requests/${request._id}`, { deadline: inHours(-2) }, HOPE)).body.error.message, /future/);
  });

  test("cancel works once, with a reason", async () => {
    const request = await createRequest(HOPE);
    const res = await api("POST", `/api/food-requests/${request._id}/cancel`, { reason: "Got food from a neighbour" }, HOPE);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "cancelled");
    assert.equal(res.body.data.cancelReason, "Got food from a neighbour");
    assert.ok(res.body.data.cancelledAt);

    assert.equal(code(await api("POST", `/api/food-requests/${request._id}/cancel`, {}, HOPE)), "REQUEST_CANCELLED");
    assert.equal(code(await api("PATCH", `/api/food-requests/${request._id}`, { quantity: 3 }, HOPE)), "REQUEST_CANCELLED");
  });

  test("a matched request (food reserved, #28) can't be edited or cancelled", async () => {
    const request = await createRequest(HOPE);
    await FoodRequest.updateOne({ _id: request._id }, { status: "matched" });
    const edit = await api("PATCH", `/api/food-requests/${request._id}`, { quantity: 3 }, HOPE);
    assert.equal(edit.status, 409);
    assert.equal(edit.body.error.code, "REQUEST_MATCHED");
    assert.equal(code(await api("POST", `/api/food-requests/${request._id}/cancel`, {}, HOPE)), "REQUEST_MATCHED");
  });

  test("an edit based on an old copy can't overwrite a change made in between", async () => {
    const request = await createRequest(HOPE);
    // Ten edits at once: each read the same version, so exactly one may win per round,
    // and the others answer 409 instead of silently overwriting.
    const results = await Promise.all(
      Array.from({ length: 10 }, (_, i) => api("PATCH", `/api/food-requests/${request._id}`, { quantity: i + 1 }, HOPE))
    );
    const ok = results.filter((r) => r.status === 200);
    assert.ok(ok.length >= 1);
    for (const r of results) if (r.status !== 200) assert.equal(r.body.error.code, "REQUEST_CHANGED");
    const saved = await FoodRequest.findById(request._id);
    assert.equal(saved.__v, ok.length);
  });
});

describe("#26 expiry after the deadline", () => {
  test("once the deadline passes the request shows as expired and can't be edited or cancelled", async () => {
    const request = await createRequest(HOPE);
    await FoodRequest.updateOne({ _id: request._id }, { deadline: new Date(Date.now() - 1000) });

    const view = await api("GET", `/api/food-requests/${request._id}`, undefined, HOPE);
    assert.equal(view.body.data.status, "expired");
    const expired = await api("GET", "/api/food-requests/mine?status=expired", undefined, HOPE);
    assert.equal(expired.body.count, 1);

    assert.equal(code(await api("PATCH", `/api/food-requests/${request._id}`, { quantity: 3 }, HOPE)), "REQUEST_EXPIRED");
    assert.equal(code(await api("POST", `/api/food-requests/${request._id}/cancel`, {}, HOPE)), "REQUEST_EXPIRED");
    // "expired" is computed, never stored.
    assert.equal((await FoodRequest.findById(request._id)).status, "pending");
  });

  test("a cancelled request stays cancelled after its deadline", async () => {
    const request = await createRequest(HOPE);
    await api("POST", `/api/food-requests/${request._id}/cancel`, {}, HOPE);
    await FoodRequest.updateOne({ _id: request._id }, { deadline: new Date(Date.now() - 1000) });
    assert.equal((await api("GET", `/api/food-requests/${request._id}`, undefined, HOPE)).body.data.status, "cancelled");
  });
});

describe("#26 demo accounts (npm run seed:food)", () => {
  test("creates approved coordinators that can request food, and is safe to run twice", async () => {
    await seedFoodAccounts();
    const again = await seedFoodAccounts();
    assert.ok(again.every((r) => !r.created));
    assert.equal(await User.countDocuments(), 4);

    const hope = await User.findOne({ email: "hope.orphanage@example.com" }).select("+passwordHash");
    assert.equal(hope.role, "coordinator");
    assert.equal(hope.coordinatorType, "orphanage");
    assert.equal(hope.status, "active");
    assert.ok(hope.passwordHash);
    assert.equal((await User.findOne({ email: "waiting.coordinator@example.com" })).status, "pending");

    const user = { _id: String(hope._id), role: hope.role, status: hope.status };
    assert.equal((await api("POST", "/api/food-requests", newRequest(), user)).status, 201);
  });

  test("adds one open demo food post that matches Hope Orphanage's request (#27)", async () => {
    await seedFoodAccounts();
    const first = await seedDemoFoodPost();
    const second = await seedDemoFoodPost();
    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(await FoodListing.countDocuments(), 1);

    const hope = await User.findOne({ email: "hope.orphanage@example.com" });
    const user = { _id: String(hope._id), role: hope.role, status: hope.status };
    const created = await api("POST", "/api/food-requests", newRequest(), user);
    const matches = await api("GET", `/api/food-requests/${created.body.data._id}/matches`, undefined, user);
    assert.deepEqual(matches.body.data.map((m) => m.listing.title), ["Chicken biryani"]);
  });
});
