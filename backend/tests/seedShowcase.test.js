const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { seedShowcase, resetShowcase, OPEN_DAYS } = require("../scripts/seedShowcase");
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
const DAY = 24 * HOUR;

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

  test("open food and requests last at least two weeks, inside the app's own limits", async () => {
    const now = new Date();
    const { kgPosts, boxPosts, hopeRequest, streetRequest } = await seedShowcase({ now, log: quiet });
    for (const rota of [kgPosts, boxPosts]) {
      const posts = rota.map((r) => r.listing).sort((a, b) => a.pickupStart - b.pickupStart);
      assert.ok(posts[0].pickupStart <= now && posts[0].pickupEnd > now, "one post is open now");
      assert.ok(posts.at(-1).pickupEnd.getTime() >= now.getTime() + OPEN_DAYS * DAY, "food until at least 15 days from now");
      posts.forEach((post, i) => {
        assert.ok(post.pickupEnd - post.pickupStart <= FoodListing.MAX_PICKUP_WINDOW_HOURS * HOUR);
        if (i > 0) assert.equal(post.pickupStart.getTime(), posts[i - 1].pickupEnd.getTime(), "no gap between posts");
        assert.equal(post.status, "open");
        assert.equal(post.remainingQuantity, post.quantity, "nothing reserved, so the donor can edit or delete it");
      });
    }
    for (const { request } of [hopeRequest, streetRequest]) {
      assert.equal(request.status, "pending");
      assert.ok(request.deadline.getTime() >= now.getTime() + OPEN_DAYS * DAY);
      assert.ok(request.deadline.getTime() <= now.getTime() + FoodRequest.MAX_DEADLINE_DAYS * DAY);
    }
  });

  test("the next run tops the food up and keeps what the app changed", async () => {
    const now = new Date();
    const first = await seedShowcase({ now, log: quiet });
    const edited = first.kgPosts[0].listing;
    await FoodListing.updateOne({ _id: edited._id }, { title: "Edited in the app", quantity: 12, remainingQuantity: 12 });

    const later = new Date(now.getTime() + 4 * DAY);
    const again = await seedShowcase({ now: later, log: quiet });
    assert.ok(again.kgPosts.some((r) => r.created), "new posts keep the food going");
    assert.ok(again.kgPosts.at(-1).listing.pickupEnd.getTime() >= later.getTime() + OPEN_DAYS * DAY);
    assert.equal((await FoodListing.findById(edited._id)).title, "Edited in the app");
    assert.equal(await FoodListing.countDocuments({ title: "Edited in the app" }), 1);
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
    assert.ok([...again.kgPosts, ...again.boxPosts].every((r) => r.created === false));
    assert.equal(again.hopeRequest.created, false);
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
