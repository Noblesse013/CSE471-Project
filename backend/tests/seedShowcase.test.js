const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { seedShowcase, resetShowcase, SHOWCASE_HOURS } = require("../scripts/seedShowcase");
const User = require("../models/User");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const OutcomeRequest = require("../models/OutcomeRequest");
const Notification = require("../models/Notification");
const { remainingOf } = require("../utils/foodOutcome");

let mongod;
const quiet = () => {};
const HOUR = 60 * 60 * 1000;

before(async () => {
  for (const key of ["ADMIN_NAME", "ADMIN_EMAIL", "ADMIN_PASSWORD", "NODE_ENV", "SEED_USER_PASSWORD"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_seed_showcase_test" });
});

after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await mongoose.connection.db.dropDatabase();
});

const counts = async () => ({
  listings: await FoodListing.countDocuments(),
  requests: await FoodRequest.countDocuments(),
  reservations: await Reservation.countDocuments(),
  pickups: await Pickup.countDocuments(),
  deliveries: await Delivery.countDocuments(),
  outcomeRequests: await OutcomeRequest.countDocuments(),
  notifications: await Notification.countDocuments()
});

describe("npm run seed:showcase", () => {
  test("Telegram and email are switched off while it runs", () => {
    assert.equal(process.env.TELEGRAM_BOT_TOKEN, "");
    assert.equal(process.env.SMTP_HOST, "");
  });

  test("open food and requests last the whole 2 days", async () => {
    const now = new Date();
    const { biryani, boxes, hopeRequest, streetRequest } = await seedShowcase({ now, log: quiet });
    for (const { listing } of [biryani, boxes]) {
      assert.equal(listing.status, "open");
      assert.equal(listing.pickupEnd.getTime(), now.getTime() + SHOWCASE_HOURS * HOUR);
    }
    for (const { request } of [hopeRequest, streetRequest]) {
      assert.equal(request.status, "pending");
      assert.ok(request.deadline.getTime() > now.getTime() + SHOWCASE_HOURS * HOUR);
    }
  });

  test("makes the six delivered pickups in the states the showcase needs", async () => {
    await seedShowcase({ log: quiet });
    const pickups = await Pickup.find({ seedKey: /^showcase-/ });
    assert.equal(pickups.length, 6);
    assert.ok(pickups.every((p) => p.status === "delivered" && p.active === false));

    const byKey = {};
    for (const pickup of pickups) byKey[pickup.seedKey.slice(-1)] = await Delivery.findOne({ pickup: pickup._id });

    const left = (d) => remainingOf(d.deliveredQuantity, d.quantities);
    assert.equal(byKey.A.confirmation, null, "A is still waiting for confirmation");
    assert.equal(byKey.B.quantities.accepted, 30);
    assert.equal(byKey.B.quantities.rejectedUnsafe, 3);
    assert.equal(byKey.B.quantities.disputed, 2);
    assert.equal(left(byKey.B), 3);
    assert.equal(byKey.C.quantities.disposed, 2);
    assert.equal(left(byKey.C), 0);
    assert.equal(byKey.E.quantities.distributed, 0);
    assert.equal(byKey.F.quantities.distributed, 11);
    assert.equal(left(byKey.F), 4);

    const pending = await OutcomeRequest.find({ status: "pending" }).sort({ type: 1 });
    assert.deepEqual(pending.map((r) => r.type), ["correction", "destination_change"]);
  });

  test("running it again adds nothing", async () => {
    await seedShowcase({ log: quiet });
    const first = await counts();
    const again = await seedShowcase({ log: quiet });
    assert.deepEqual(await counts(), first);
    assert.equal(again.biryani.created, false);
    assert.ok(again.deliveries.every(([, , result]) => result.created === false));
  });

  test("--reset only clears the showcase accounts", async () => {
    await seedShowcase({ log: quiet });
    const other = await User.create({
      name: "Someone else", email: "someone.else@example.com", role: "donor", status: "active", passwordHash: "x"
    });
    const theirs = await FoodListing.create({
      donor: other._id, title: "Their rice", quantity: 5, remainingQuantity: 5, unit: "kg",
      pickupLocation: { address: "Gulshan, Dhaka", lat: 23.79, lon: 90.41 },
      pickupStart: new Date(), pickupEnd: new Date(Date.now() + HOUR)
    });

    const cleared = await resetShowcase();
    assert.equal(cleared.skipped, undefined);
    assert.equal(cleared.pickups, 6);
    assert.ok(await FoodListing.exists({ _id: theirs._id }), "someone else's post is kept");
    assert.equal(await Pickup.countDocuments(), 0);
    assert.equal(await Delivery.countDocuments(), 0);
    assert.equal(await OutcomeRequest.countDocuments(), 0);

    const fresh = await seedShowcase({ reset: true, log: quiet });
    assert.equal(fresh.deliveries.length, 6);
    assert.ok(fresh.deliveries.every(([, , result]) => result.created === true));
  });
});
