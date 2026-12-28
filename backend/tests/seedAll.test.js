const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { seedAll, resetDemoFood, DEMO_ADMIN } = require("../scripts/seedAll");
const User = require("../models/User");
const Event = require("../models/Event");
const Provider = require("../models/Provider");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const CoordinatorCredential = require("../models/CoordinatorCredential");
const Collector = require("../models/Collector");
const Reservation = require("../models/Reservation");
const { rankMatches } = require("../utils/matching");
const { KG_POSTS } = require("../scripts/openFood");

let mongod;
const quiet = () => {};

before(async () => {
  // The seed reads these from .env; the tests use the demo admin and the demo password.
  for (const key of ["ADMIN_NAME", "ADMIN_EMAIL", "ADMIN_PASSWORD", "NODE_ENV"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_seed_all_test" });
});

after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
});

describe("npm run seed:all", () => {
  test("creates demo data for every feature", async () => {
    await seedAll({ log: quiet });

    const role = async (email) => (await User.findOne({ email })).role;
    assert.equal(await role(DEMO_ADMIN.email), "admin");
    assert.equal(await role("event.host@example.com"), "host");
    assert.equal(await role("food.donor@example.com"), "donor");
    assert.equal(await User.countDocuments({ role: "vendor" }), 4);
    assert.equal(await User.countDocuments({ role: "coordinator" }), 3);

    assert.ok(await Event.countDocuments() >= 5, "Tareq's events");
    assert.equal(await Provider.countDocuments(), 4, "Ridita's vendors");
    assert.equal(await Provider.countDocuments({ "credential.status": "pending" }), 1, "one vendor waits for review");
    assert.ok(await Collector.countDocuments() > 0, "Assignment 03 collectors");

    // #20: the pending coordinator is in the admin queue.
    const waiting = await User.findOne({ email: "waiting.coordinator@example.com" });
    assert.equal(waiting.status, "pending");
    assert.equal((await CoordinatorCredential.findOne({ user: waiting._id })).status, "pending");

    // #27: Hope Orphanage's ready request is matched with every kg post; the meal boxes can't be (unit).
    const hope = await User.findOne({ email: "hope.orphanage@example.com" });
    const request = await FoodRequest.findOne({ coordinator: hope._id });
    const listings = await FoodListing.find();
    const { matches, skipped } = rankMatches(listings, request);
    const kg = listings.filter((l) => l.unit === "kg");
    assert.ok(kg.length >= 5, "a kg post for every 72 hours of the next 15 days");
    assert.equal(matches.length, kg.length);
    assert.ok(matches.every((m) => KG_POSTS.some((p) => p.title === m.listing.title) && m.coversNeed));
    assert.deepEqual(skipped, { unit: listings.length - kg.length });
  });

  test("is safe to run twice: nothing is added again and existing accounts keep their password", async () => {
    await seedAll({ log: quiet });
    const adminBefore = await User.findOne({ email: DEMO_ADMIN.email }).select("+passwordHash");
    const counts = async () => Promise.all([User, Event, Provider, FoodListing, FoodRequest, CoordinatorCredential, Collector]
      .map((Model) => Model.countDocuments()));
    const before = await counts();

    const second = await seedAll({ log: quiet });
    assert.equal(second.admin.created, false);
    assert.equal(second.request.created, false);
    assert.equal(second.proof.created, false);
    assert.deepEqual(await counts(), before);
    const adminAfter = await User.findOne({ email: DEMO_ADMIN.email }).select("+passwordHash");
    assert.equal(adminAfter.passwordHash, adminBefore.passwordHash);
  });

  test("an existing account with the admin email is left alone (never promoted or changed)", async () => {
    await User.create({ name: "Someone", email: DEMO_ADMIN.email, passwordHash: "x", role: "host", status: "active" });
    const { admin } = await seedAll({ log: quiet });
    assert.equal(admin.created, false);
    assert.equal((await User.findOne({ email: DEMO_ADMIN.email })).role, "host");
  });

  test("--reset gives the demo food a clean start after a practice run", async () => {
    await seedAll({ log: quiet });
    // Practice: Hope reserves 20 kg of the biryani, and the admin approves the waiting coordinator.
    const hope = await User.findOne({ email: "hope.orphanage@example.com" });
    const request = await FoodRequest.findOne({ coordinator: hope._id });
    const biryani = await FoodListing.findOne({ title: "Chicken biryani" });
    await Reservation.create({ listing: biryani._id, request: request._id, coordinator: hope._id, quantity: 20, unit: "kg", requestQuantity: 20 });
    await FoodListing.updateOne({ _id: biryani._id }, { remainingQuantity: 10, status: "partially_reserved" });
    await FoodRequest.updateOne({ _id: request._id }, { reservedQuantity: 20, status: "matched" });
    const waiting = await User.findOne({ email: "waiting.coordinator@example.com" });
    await User.updateOne({ _id: waiting._id }, { status: "active" });
    await CoordinatorCredential.updateOne({ user: waiting._id }, { status: "approved" });

    await seedAll({ reset: true, log: quiet });

    assert.equal(await Reservation.countDocuments(), 0);
    const freshBiryani = await FoodListing.findOne({ title: "Chicken biryani" });
    assert.equal(freshBiryani.remainingQuantity, 30);
    assert.equal(freshBiryani.status, "open");
    const freshRequest = await FoodRequest.findOne({ coordinator: hope._id });
    assert.equal(freshRequest.status, "pending");
    assert.equal(freshRequest.reservedQuantity, 0);
    assert.equal((await User.findOne({ email: "waiting.coordinator@example.com" })).status, "pending");
    assert.equal((await CoordinatorCredential.findOne({ user: waiting._id })).status, "pending");
  });

  test("--reset never deletes someone else's food data", async () => {
    await seedAll({ log: quiet });
    const realDonor = await User.create({ name: "Real Donor", email: "real@donor.test", passwordHash: "x", role: "donor", status: "active" });
    const realPost = await FoodListing.create({
      donor: realDonor._id, title: "Real rice", quantity: 10, remainingQuantity: 5, unit: "kg",
      pickupLocation: { address: "Somewhere", lat: 23.8, lon: 90.36 },
      pickupStart: new Date(), pickupEnd: new Date(Date.now() + 3600000), status: "partially_reserved"
    });
    // A demo coordinator reserved the REAL post: the clean-up must leave everything alone.
    const hope = await User.findOne({ email: "hope.orphanage@example.com" });
    const request = await FoodRequest.findOne({ coordinator: hope._id });
    await Reservation.create({ listing: realPost._id, request: request._id, coordinator: hope._id, quantity: 5, unit: "kg", requestQuantity: 5 });
    const before = await FoodListing.countDocuments();

    const result = await resetDemoFood();
    assert.ok(result.skipped);
    assert.equal(await FoodListing.countDocuments(), before);
    assert.equal(await Reservation.countDocuments(), 1);
    assert.ok(await FoodListing.findById(realPost._id));
  });

  test("in production, no demo admin is made unless ADMIN_EMAIL and ADMIN_PASSWORD are set", async () => {
    process.env.NODE_ENV = "production";
    try {
      const { admin } = await seedAll({ log: quiet });
      assert.ok(admin.skipped);
      assert.equal(await User.countDocuments({ role: "admin" }), 0);
    } finally {
      delete process.env.NODE_ENV;
    }
  });
});
