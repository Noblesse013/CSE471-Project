const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const foodRequestRoutes = require("../routes/api/foodRequestRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const matching = require("../utils/matching");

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

const HOPE = { _id: "64d000000000000000000001", role: "coordinator", coordinatorType: "orphanage", status: "active" };
const STREET = { _id: "64d000000000000000000002", role: "coordinator", coordinatorType: "outreach", status: "active" };
const DONOR = "64d000000000000000000003";

const HOUR = 60 * 60 * 1000;
const inHours = (n) => new Date(Date.now() + n * HOUR);

// Mirpur 10, Dhaka. Points below are measured from here.
const MIRPUR = { address: "Hope Orphanage, Road 3, Mirpur 10, Dhaka", lat: 23.8069, lon: 90.3687 };
const NEARBY = { address: "Road 7, Mirpur 2, Dhaka", lat: 23.8103, lon: 90.3550 }; // ~1.4 km
const GULSHAN = { address: "Road 5, Gulshan, Dhaka", lat: 23.7925, lon: 90.4078 }; // ~4.3 km
const SAVAR = { address: "Savar Bazar, Savar", lat: 23.8583, lon: 90.2667 }; // ~11.8 km
const GAZIPUR = { address: "Chowrasta, Gazipur", lat: 23.9999, lon: 90.4203 }; // ~22 km

async function api(method, path, body, user) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

const listing = (overrides = {}) => FoodListing.create({
  donor: DONOR,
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

const request = (overrides = {}) => FoodRequest.create({
  coordinator: HOPE._id,
  quantity: 20,
  unit: "kg",
  dietaryNeeds: ["halal"],
  location: MIRPUR,
  deadline: inHours(24),
  ...overrides
});

async function matchesFor(req, user = HOPE) {
  const res = await api("GET", `/api/food-requests/${req._id}/matches`, undefined, user);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body;
}
const titles = (body) => body.data.map((m) => m.listing.title);

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_matching_test" });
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
  delete process.env.MATCH_MAX_DISTANCE_KM;
  await Promise.all([FoodListing.deleteMany({}), FoodRequest.deleteMany({})]);
});

describe("#27 the matching rules (utils/matching.js)", () => {
  test("distance uses the haversine formula", () => {
    assert.equal(matching.distanceKm(MIRPUR, MIRPUR), 0);
    const km = matching.distanceKm(MIRPUR, GULSHAN);
    assert.ok(km > 4 && km < 5, `Mirpur 10 to Gulshan is about 4.3 km, got ${km}`);
    assert.ok(matching.distanceKm(MIRPUR, GAZIPUR) > 15);
  });

  test("diets are strict; vegan also fits vegetarian and dairy-free, nothing else is assumed", () => {
    const req = { dietaryNeeds: ["vegetarian", "dairy_free"] };
    assert.deepEqual(matching.missingDiets({ dietaryTags: ["vegan"] }, req), []);
    assert.deepEqual(matching.missingDiets({ dietaryTags: ["vegetarian"] }, req), ["dairy_free"]);
    assert.deepEqual(matching.missingDiets({ dietaryTags: [] }, { dietaryNeeds: ["halal"] }), ["halal"]);
    assert.deepEqual(matching.missingDiets({ dietaryTags: ["vegan"] }, { dietaryNeeds: ["halal"] }), ["halal"]);
    assert.deepEqual(matching.missingDiets({ dietaryTags: ["halal", "nut_free"] }, { dietaryNeeds: [] }), []);
  });

  test("units are compared after converting (g to kg, ml to litre); counted units only match themselves", () => {
    assert.equal(matching.convertQuantity(500, "g", "kg"), 0.5);
    assert.equal(matching.convertQuantity(2, "kg", "g"), 2000);
    assert.equal(matching.convertQuantity(1500, "ml", "litre"), 1.5);
    assert.equal(matching.convertQuantity(10, "plate", "plate"), 10);
    assert.equal(matching.convertQuantity(10, "kg", "plate"), null);
    assert.equal(matching.convertQuantity(10, "kg", "litre"), null);
    assert.deepEqual(matching.comparableUnits("kg", ["kg", "g", "litre", "plate"]), ["kg", "g"]);
  });
});

describe("#27 hard filters: unsuitable food is never suggested", () => {
  test("wrong diet", async () => {
    await listing({ title: "Halal biryani" });
    await listing({ title: "Beef curry", dietaryTags: [] });
    await listing({ title: "Veg khichuri", dietaryTags: ["vegetarian"] });
    const body = await matchesFor(await request());
    assert.deepEqual(titles(body), ["Halal biryani"]);
    assert.deepEqual(body.skipped, [{ reason: "diet", count: 2, message: matching.SKIP_REASONS.diet }]);
  });

  test("expired, cancelled and fully reserved posts", async () => {
    await listing({ title: "Fresh" });
    await listing({ title: "Expired", pickupStart: inHours(-5), pickupEnd: inHours(-1) });
    await listing({ title: "Cancelled", status: "cancelled" });
    await listing({ title: "Fully reserved", status: "reserved", remainingQuantity: 0 });
    await listing({ title: "Nothing left", status: "partially_reserved", remainingQuantity: 0 });
    const body = await matchesFor(await request());
    assert.deepEqual(titles(body), ["Fresh"]);
  });

  test("a different unit", async () => {
    await listing({ title: "In kg" });
    await listing({ title: "In grams", quantity: 15000, remainingQuantity: 15000, unit: "g" });
    await listing({ title: "In plates", quantity: 50, remainingQuantity: 50, unit: "plate" });
    const body = await matchesFor(await request());
    assert.deepEqual(titles(body).sort(), ["In grams", "In kg"]);
    const grams = body.data.find((m) => m.listing.title === "In grams");
    assert.equal(grams.availableQuantity, 15, "15000 g is shown as 15 kg, the request's unit");
  });

  test("the pickup window: must start before the deadline", async () => {
    await listing({ title: "Before deadline", pickupStart: inHours(2), pickupEnd: inHours(8) });
    await listing({ title: "After deadline", pickupStart: inHours(30), pickupEnd: inHours(34) });
    const body = await matchesFor(await request({ deadline: inHours(24) }));
    assert.deepEqual(titles(body), ["Before deadline"]);
    assert.deepEqual(body.skipped.map((s) => s.reason), ["time"]);
  });

  test("too far away (15 km by default, a setting)", async () => {
    await listing({ title: "Savar", pickupLocation: SAVAR });
    await listing({ title: "Gazipur", pickupLocation: GAZIPUR });
    const req = await request();
    assert.deepEqual(titles(await matchesFor(req)), ["Savar"]);

    process.env.MATCH_MAX_DISTANCE_KM = "5";
    const body = await matchesFor(req);
    assert.deepEqual(titles(body), []);
    assert.equal(body.maxDistanceKm, 5);
    assert.deepEqual(body.skipped, [{ reason: "distance", count: 2, message: matching.SKIP_REASONS.distance }]);
  });

  test("missing coordinates leave the post out instead of crashing", async () => {
    const post = await listing();
    const check = matching.checkMatch(
      { ...post.toObject(), pickupLocation: { address: "Somewhere", lat: undefined, lon: undefined } },
      await request()
    );
    assert.deepEqual(check, { ok: false, reason: "distance" });
  });

  test("the coordinator's own post is not suggested to them", async () => {
    await listing({ title: "Mine", donor: HOPE._id });
    await listing({ title: "A donor's" });
    assert.deepEqual(titles(await matchesFor(await request())), ["A donor's"]);
  });
});

describe("#27 ranking", () => {
  test("closer, covering more of the need, and pickup ending sooner rank higher", async () => {
    await listing({ title: "Far, small", pickupLocation: SAVAR, quantity: 5, remainingQuantity: 5 });
    await listing({ title: "Near, covers all", pickupLocation: NEARBY, quantity: 30 });
    await listing({ title: "Near, small", pickupLocation: NEARBY, quantity: 5, remainingQuantity: 5 });
    await listing({ title: "Mid, covers all", pickupLocation: GULSHAN, quantity: 25, remainingQuantity: 25 });
    const body = await matchesFor(await request({ quantity: 20 }));
    assert.deepEqual(titles(body), ["Near, covers all", "Mid, covers all", "Near, small", "Far, small"]);
    const scores = body.data.map((m) => m.score);
    assert.deepEqual([...scores].sort((a, b) => b - a), scores);
    assert.equal(body.data[0].coversNeed, true);
    assert.equal(body.data[2].coversNeed, false);
  });

  test("of two equal posts, the one whose pickup ends sooner ranks higher", async () => {
    await listing({ title: "Ends later", pickupEnd: inHours(40) });
    await listing({ title: "Ends sooner", pickupEnd: inHours(3) });
    assert.deepEqual(titles(await matchesFor(await request())), ["Ends sooner", "Ends later"]);
  });

  test("equal scores are ordered by pickup start, so the order is stable", async () => {
    const end = inHours(6);
    await listing({ title: "Starts later", pickupStart: inHours(2), pickupEnd: end });
    await listing({ title: "Starts sooner", pickupStart: inHours(1), pickupEnd: end });
    for (let i = 0; i < 3; i++) {
      assert.deepEqual(titles(await matchesFor(await request())), ["Starts sooner", "Starts later"]);
    }
  });

  test("each match says why it matched", async () => {
    await listing({ quantity: 30 });
    const [match] = (await matchesFor(await request({ quantity: 20 }))).data;
    assert.match(match.reasons[0], /^1\.\d km away$/);
    assert.equal(match.reasons[1], "Halal");
    assert.equal(match.reasons[2], "20 of 20 kg (all you need)");
    assert.match(match.reasons[3], /^pickup until /);
    assert.ok(match.distanceKm > 1 && match.distanceKm < 2);
    assert.equal(match.listing.title, "Chicken biryani");
    assert.equal(match.listing.status, "open");
  });
});

describe("#27 who can see matches", () => {
  test("only the coordinator who made the request, and only while it's open", async () => {
    await listing();
    const req = await request();
    assert.equal((await api("GET", `/api/food-requests/${req._id}/matches`, undefined, STREET)).status, 404);
    assert.equal((await api("GET", `/api/food-requests/${req._id}/matches`)).status, 401);

    await FoodRequest.updateOne({ _id: req._id }, { deadline: new Date(Date.now() - 1000) });
    const expired = await api("GET", `/api/food-requests/${req._id}/matches`, undefined, HOPE);
    assert.equal(expired.status, 409);
    assert.equal(expired.body.error.code, "REQUEST_CLOSED");

    const cancelled = await request({ status: "cancelled" });
    assert.equal((await api("GET", `/api/food-requests/${cancelled._id}/matches`, undefined, HOPE)).status, 409);
  });

  test("no posts at all is an empty list, not an error", async () => {
    const body = await matchesFor(await request());
    assert.equal(body.count, 0);
    assert.deepEqual(body.data, []);
    assert.deepEqual(body.skipped, []);
  });
});

describe("#27 matches on the dashboard (GET /api/food-requests/mine)", () => {
  const mine = async () => {
    const res = await api("GET", "/api/food-requests/mine", undefined, HOPE);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    return res.body.data;
  };

  test("each waiting request says how many posts match it and which is best, same order as /matches", async () => {
    await listing({ title: "Chicken biryani" });
    await listing({ title: "Beef tehari", pickupLocation: GULSHAN });
    await listing({ title: "Veg khichuri", unit: "plate", quantity: 15 }); // wrong unit: not counted
    const req = await request();

    const [shown] = await mine();
    assert.equal(shown.suggestions.count, 2);
    assert.equal(shown.suggestions.best.title, "Chicken biryani");
    assert.equal(shown.suggestions.best.title, titles(await matchesFor(req))[0]);
    assert.equal(shown.suggestions.best.coversNeed, true);
    assert.ok(shown.suggestions.best.distanceKm < 2);
    // The dashboard's "Matching food" list: same posts, same order as /matches.
    assert.deepEqual(shown.suggestions.top.map((m) => m.title), titles(await matchesFor(req)));
    const [first] = shown.suggestions.top;
    assert.ok(first.pickupEnd && first.address && first.reasons.length);
    assert.equal(first.availableQuantity, 30);
  });

  test("the dashboard lists at most 5 matches per request, but counts them all", async () => {
    for (let i = 0; i < 7; i++) await listing({ title: `Post ${i}` });
    await request();
    const [shown] = await mine();
    assert.equal(shown.suggestions.count, 7);
    assert.equal(shown.suggestions.top.length, 5);
  });

  test("no matching food: count 0 and no best", async () => {
    await listing({ pickupLocation: GAZIPUR });
    await request();
    const [shown] = await mine();
    assert.deepEqual(shown.suggestions, { count: 0, top: [], best: null });
  });

  test("requests that are closed or already have all their food get no suggestions", async () => {
    await listing();
    await request({ status: "cancelled" });
    await request({ reservedQuantity: 20, status: "matched" });
    const shown = await mine();
    assert.equal(shown.length, 2);
    for (const r of shown) assert.equal(r.suggestions, null);
  });

  test("another coordinator's requests are never listed", async () => {
    await listing();
    await request({ coordinator: STREET._id });
    assert.deepEqual(await mine(), []);
  });
});
