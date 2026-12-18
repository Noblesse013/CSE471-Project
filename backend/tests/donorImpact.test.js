const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Delivery = require("../models/Delivery");
const { impactFor, RECENT_SHOWN } = require("../utils/donorImpact");
const donorImpactRoutes = require("../routes/api/donorImpactRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

let mongod;
let users;
let server;
let base;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api", donorImpactRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const actor = (user) => ({ _id: String(user._id), name: user.name, role: user.role, status: user.status });

async function api(path, user) {
  const headers = {};
  if (user) headers["X-Test-User"] = JSON.stringify(actor(user));
  const res = await fetch(base + path, { headers });
  return { status: res.status, body: await res.json() };
}

const at = (day) => new Date(`${day}T10:00:00+06:00`);

function record({ donor, coordinator, coordinatorType = "orphanage", foodName, unit = "kg", delivered, parts = {}, day, distributions = [] }) {
  return {
    pickup: new mongoose.Types.ObjectId(),
    donor: donor._id,
    coordinator: coordinator._id,
    coordinatorType,
    foodName,
    deliveredQuantity: delivered,
    unit,
    deliveredAt: at(day),
    quantities: parts,
    distributions
  };
}

const handedOut = (by, quantity, peopleServed) => ({ quantity, peopleServed, area: "Kamalapur", distributedOn: "2026-12-08", by, at: at("2026-12-08") });

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_donor_impact_test" });
  await User.syncIndexes();

  const passwordHash = "not-used-in-these-tests";
  const created = await User.create([
    { name: "Dana Donor", email: "dana@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Other Donor", email: "other@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Hasan Host", email: "host@test.org", passwordHash, role: "host", status: "active" },
    { name: "Hope Orphanage", email: "hope@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Street Meals", email: "street@test.org", passwordHash, role: "coordinator", coordinatorType: "outreach", status: "active" },
    { name: "Ayesha Admin", email: "admin@test.org", passwordHash, role: "admin", status: "active" }
  ]);
  users = { donor: created[0], other: created[1], host: created[2], hope: created[3], street: created[4], admin: created[5] };

  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await Delivery.deleteMany({});
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("My impact", () => {
  test("adds up only this donor's delivered food, per unit and per month", async () => {
    await Delivery.create([
      record({ donor: users.donor, coordinator: users.hope, foodName: "Chicken biryani", delivered: 20, parts: { accepted: 15, disposed: 2 }, day: "2026-11-20" }),
      record({
        donor: users.donor, coordinator: users.street, coordinatorType: "outreach", foodName: "Rice", delivered: 10,
        parts: { distributed: 8 }, day: "2026-12-08",
        distributions: [handedOut(users.street._id, 6, 40), handedOut(users.street._id, 2, 15)]
      }),
      record({ donor: users.donor, coordinator: users.hope, foodName: "Vegetable curry", unit: "plate", delivered: 30, parts: { accepted: 30 }, day: "2026-12-10" }),
      record({ donor: users.other, coordinator: users.hope, foodName: "Not mine", delivered: 99, day: "2026-12-10" }),
      // Not delivered yet: never counted.
      { pickup: new mongoose.Types.ObjectId(), donor: users.donor._id, coordinator: users.hope._id, foodName: "On the way", deliveredQuantity: 5, unit: "kg", deliveredAt: null }
    ]);

    const impact = await impactFor(users.donor);
    assert.deepEqual(impact.summary, { deliveries: 3, organizations: 2, peopleServed: 55 });
    assert.deepEqual(impact.totals, [
      { unit: "kg", deliveries: 2, delivered: 30, accepted: 15, distributed: 8, wasted: 2 },
      { unit: "plate", deliveries: 1, delivered: 30, accepted: 30, distributed: 0, wasted: 0 }
    ], "the unit with the most deliveries first, never by comparing amounts across units");
    assert.deepEqual(impact.months, [
      { month: "2026-12", deliveries: 2, totals: [{ unit: "plate", delivered: 30 }, { unit: "kg", delivered: 10 }] },
      { month: "2026-11", deliveries: 1, totals: [{ unit: "kg", delivered: 20 }] }
    ]);
    assert.deepEqual(impact.recent.map((row) => row.foodName), ["Vegetable curry", "Rice", "Chicken biryani"], "newest first");
    assert.equal(impact.recent[1].receiver, "Street Meals");
    assert.equal(impact.recent[1].category, "street");
    assert.ok(impact.recent[0].pickup, "each row can open its outcome page");
    assert.equal(JSON.stringify(impact).includes("@"), false, "no email addresses");
  });

  test("a month is the Dhaka month, and the recent list is capped", async () => {
    const many = Array.from({ length: RECENT_SHOWN + 2 }, (_, i) => record({
      donor: users.donor, coordinator: users.hope, foodName: `Meal ${i}`, delivered: 1, day: "2026-12-05"
    }));
    // 30 Nov 19:30 UTC is 1 Dec 01:30 in Dhaka.
    many.push({ ...record({ donor: users.donor, coordinator: users.hope, foodName: "Late night", delivered: 1, day: "2026-12-05" }), deliveredAt: new Date("2026-11-30T19:30:00Z") });
    await Delivery.create(many);

    const impact = await impactFor(users.donor);
    assert.equal(impact.recent.length, RECENT_SHOWN);
    assert.deepEqual(impact.months.map((month) => month.month), ["2026-12"]);
    assert.equal(impact.months[0].deliveries, RECENT_SHOWN + 3);
  });

  test("nothing delivered yet gives zeros and empty lists, not made-up numbers", async () => {
    const impact = await impactFor(users.donor);
    assert.deepEqual(impact, { summary: { deliveries: 0, organizations: 0, peopleServed: 0 }, totals: [], months: [], recent: [] });
  });

  test("hosts who shared leftovers see theirs; others are refused", async () => {
    await Delivery.create(record({ donor: users.host, coordinator: users.hope, foodName: "Pizza boxes", unit: "box", delivered: 4, day: "2026-12-11" }));
    const host = await api("/api/impact/mine", users.host);
    assert.equal(host.status, 200);
    assert.equal(host.body.data.summary.deliveries, 1);

    const donor = await api("/api/impact/mine", users.donor);
    assert.equal(donor.status, 200);
    assert.equal(donor.body.data.summary.deliveries, 0, "the host's food isn't the donor's");

    assert.equal((await api("/api/impact/mine", users.hope)).status, 403);
    assert.equal((await api("/api/impact/mine", users.admin)).status, 403);
    assert.equal((await api("/api/impact/mine")).status, 401);
  });
});
