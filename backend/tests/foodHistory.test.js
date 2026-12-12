const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Delivery = require("../models/Delivery");
const foodHistory = require("../utils/foodHistory");
const foodHistoryRoutes = require("../routes/api/foodHistoryRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// #99 The donation and waste history keeps each role inside its own records (Round 5). The first
// tests use the query builder directly; the last ones call GET /api/food-history like the page does.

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
  app.use("/api", foodHistoryRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const actor = (user) => ({ _id: String(user._id), name: user.name, role: user.role, status: user.status });

async function api(path, user) {
  const headers = {};
  if (user) headers["X-Test-User"] = JSON.stringify(actor(user));
  const res = await fetch(base + path, { headers });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, body: json, text };
}

const code = (res) => res.body && res.body.error && res.body.error.code;

const at = (day) => new Date(`${day}T10:00:00+06:00`);
const newPickup = () => new mongoose.Types.ObjectId();

function record({ donor, coordinator, coordinatorType = "orphanage", foodName, unit = "kg", delivered, parts = {}, day }) {
  return {
    pickup: newPickup(),
    donor: donor._id,
    coordinator: coordinator._id,
    coordinatorType,
    foodName,
    deliveredQuantity: delivered,
    unit,
    deliveredAt: at(day),
    quantities: parts
  };
}

// Four deliveries across two donors, two organizations and three units.
function seedHistory() {
  return Delivery.create([
    record({
      donor: users.donor, coordinator: users.coordX, foodName: "Chicken biryani",
      delivered: 20, parts: { accepted: 15, disposed: 2 }, day: "2026-12-05"
    }),
    record({
      donor: users.donor, coordinator: users.coordX, foodName: "Rice",
      delivered: 5, parts: { distributed: 5 }, day: "2026-12-08"
    }),
    record({
      donor: users.otherDonor, coordinator: users.coordY, coordinatorType: "outreach", foodName: "Vegetable curry",
      unit: "plate", delivered: 10, parts: { accepted: 10 }, day: "2026-12-10"
    }),
    record({
      donor: users.host, coordinator: users.coordY, coordinatorType: "outreach", foodName: "Pizza boxes",
      unit: "box", delivered: 4, parts: { accepted: 4 }, day: "2026-12-11"
    })
  ]);
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_food_history_test" });
  await User.syncIndexes();

  const passwordHash = "not-used-in-these-tests";
  const created = await User.create([
    { name: "Dana Donor", email: "dana@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Other Donor", email: "otherdonor@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Hasan Host", email: "host@test.org", passwordHash, role: "host", status: "active" },
    { name: "Hope Orphanage", email: "hope@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Street Meals", email: "street@test.org", passwordHash, role: "coordinator", coordinatorType: "outreach", status: "active" },
    { name: "Pending Orphanage", email: "pending@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "pending" },
    { name: "Vera Vendor", email: "vendor@test.org", passwordHash, role: "vendor", status: "active" },
    { name: "Ayesha Admin", email: "admin@test.org", passwordHash, role: "admin", status: "active" }
  ]);
  users = {
    donor: created[0],
    otherDonor: created[1],
    host: created[2],
    coordX: created[3],
    coordY: created[4],
    pendingCoord: created[5],
    vendor: created[6],
    admin: created[7]
  };

  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

beforeEach(async () => {
  await Delivery.deleteMany({});
  await seedHistory();
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("readHistoryQuery", () => {
  test("reads search, dates, kind and pages, with a default page size", () => {
    const ok = foodHistory.readHistoryQuery({
      q: "  biryani ", from: "2026-12-01", to: "2026-12-12", kind: "wasted", page: "2", limit: "5"
    });
    assert.deepEqual(ok.params, {
      search: "biryani", from: "2026-12-01", to: "2026-12-12", kind: "wasted", page: 2, limit: 5
    });
    assert.equal(foodHistory.readHistoryQuery({}).params.limit, 20);
    assert.equal(foodHistory.readHistoryQuery({ search: "rice" }).params.search, "rice");
  });

  test("refuses an unknown kind, bad or backwards dates, and bad pages", () => {
    assert.match(foodHistory.readHistoryQuery({ kind: "cooked" }).error, /Choose a kind/);
    assert.match(foodHistory.readHistoryQuery({ from: "2026-02-30" }).error, /real day/);
    assert.match(foodHistory.readHistoryQuery({ to: "12 Dec" }).error, /real day/);
    assert.match(foodHistory.readHistoryQuery({ from: "2026-12-12", to: "2026-12-01" }).error, /can't be after/);
    assert.match(foodHistory.readHistoryQuery({ page: "0" }).error, /page/);
    assert.match(foodHistory.readHistoryQuery({ limit: "51" }).error, /page size/);
    assert.match(foodHistory.readHistoryQuery({ q: "x".repeat(121) }).error, /search/);
  });
});

describe("who sees what", () => {
  test("a donor sees only their own food", async () => {
    const page = await foodHistory.historyPage(users.donor, {});
    assert.equal(page.total, 2);
    assert.deepEqual(page.records.map((row) => row.foodName), ["Rice", "Chicken biryani"], "newest first");
    assert.equal(page.records[1].donor.name, "Dana Donor");
    assert.equal(page.records[1].coordinator.name, "Hope Orphanage");
    assert.equal(page.records[1].parts.accepted, 15);
    assert.equal(page.records[1].remaining, 3);

    const other = await foodHistory.historyPage(users.otherDonor, {});
    assert.deepEqual(other.records.map((row) => row.foodName), ["Vegetable curry"]);
  });

  test("a host who posted leftovers sees their own food", async () => {
    const page = await foodHistory.historyPage(users.host, {});
    assert.equal(page.total, 1);
    assert.equal(page.records[0].foodName, "Pizza boxes");
  });

  test("a coordinator sees only what their organization received", async () => {
    const hope = await foodHistory.historyPage(users.coordX, {});
    assert.equal(hope.total, 2);
    assert.ok(hope.records.every((row) => row.coordinator.name === "Hope Orphanage"));

    const street = await foodHistory.historyPage(users.coordY, {});
    assert.equal(street.total, 2);
    assert.ok(street.records.every((row) => row.coordinator.name === "Street Meals"));
  });

  test("an admin sees everything; other roles and unapproved coordinators get nothing", async () => {
    const all = await foodHistory.historyPage(users.admin, {});
    assert.equal(all.total, 4);

    assert.equal((await foodHistory.historyPage(users.vendor, {})).forbidden, true);
    assert.equal((await foodHistory.historyPage(users.pendingCoord, {})).forbidden, true);
    assert.equal((await foodHistory.historyPage(null, {})).forbidden, true);
  });
});

describe("search, dates, kind and pages", () => {
  test("search is a case-insensitive food name, not a regular expression", async () => {
    const rice = await foodHistory.historyPage(users.donor, { q: "RICE" });
    assert.deepEqual(rice.records.map((row) => row.foodName), ["Rice"]);

    const literal = await foodHistory.historyPage(users.donor, { q: "." });
    assert.equal(literal.total, 0, "a dot is searched as a dot");
    assert.equal((await foodHistory.historyPage(users.donor, { q: "(" })).total, 0);
  });

  test("the date range is inclusive in Dhaka days", async () => {
    const from = await foodHistory.historyPage(users.donor, { from: "2026-12-06" });
    assert.deepEqual(from.records.map((row) => row.foodName), ["Rice"]);

    const to = await foodHistory.historyPage(users.donor, { to: "2026-12-05" });
    assert.deepEqual(to.records.map((row) => row.foodName), ["Chicken biryani"]);

    const oneDay = await foodHistory.historyPage(users.donor, { from: "2026-12-08", to: "2026-12-08" });
    assert.deepEqual(oneDay.records.map((row) => row.foodName), ["Rice"]);
  });

  test("kind filters by the part that was recorded", async () => {
    const accepted = await foodHistory.historyPage(users.donor, { kind: "accepted" });
    assert.deepEqual(accepted.records.map((row) => row.foodName), ["Chicken biryani"]);

    const distributed = await foodHistory.historyPage(users.donor, { kind: "distributed" });
    assert.deepEqual(distributed.records.map((row) => row.foodName), ["Rice"]);

    const wasted = await foodHistory.historyPage(users.donor, { kind: "wasted" });
    assert.deepEqual(wasted.records.map((row) => row.foodName), ["Chicken biryani"]);

    const donated = await foodHistory.historyPage(users.donor, { kind: "donated" });
    assert.equal(donated.total, 2);
  });

  test("pages count the authorized records, not all records", async () => {
    const first = await foodHistory.historyPage(users.donor, { limit: "1" });
    assert.equal(first.total, 2);
    assert.equal(first.pages, 2);
    assert.deepEqual(first.records.map((row) => row.foodName), ["Rice"]);

    const second = await foodHistory.historyPage(users.donor, { limit: "1", page: "2" });
    assert.deepEqual(second.records.map((row) => row.foodName), ["Chicken biryani"]);

    const empty = await foodHistory.historyPage(users.donor, { page: "3" });
    assert.equal(empty.records.length, 0);
    assert.equal(empty.total, 2);
  });
});

describe("totals", () => {
  test("totals stay per unit and follow the filter", async () => {
    const all = await foodHistory.historyPage(users.admin, {});
    assert.deepEqual(all.totals.find((row) => row.unit === "kg"), {
      unit: "kg", records: 2, delivered: 25, accepted: 15, distributed: 5, wasted: 2
    });
    assert.deepEqual(all.totals.find((row) => row.unit === "plate"), {
      unit: "plate", records: 1, delivered: 10, accepted: 10, distributed: 0, wasted: 0
    });

    const wasted = await foodHistory.historyPage(users.admin, { kind: "wasted" });
    assert.deepEqual(wasted.totals, [
      { unit: "kg", records: 1, delivered: 20, accepted: 15, distributed: 0, wasted: 2 }
    ]);
  });

  test("totals never show floating-point noise", async () => {
    await Delivery.deleteMany({});
    await Delivery.create(record({
      donor: users.donor, coordinator: users.coordX, foodName: "Dal",
      delivered: 0.3, parts: { accepted: 0.1, disposed: 0.2 }, day: "2026-12-09"
    }));

    const page = await foodHistory.historyPage(users.admin, {});
    assert.deepEqual(page.totals, [
      { unit: "kg", records: 1, delivered: 0.3, accepted: 0.1, distributed: 0, wasted: 0.2 }
    ]);
  });
});

describe("GET /api/food-history", () => {
  test("needs login and a role the history is for", async () => {
    assert.equal((await api("/api/food-history")).status, 401);
    for (const user of [users.vendor, users.pendingCoord]) {
      const res = await api("/api/food-history", user);
      assert.equal(res.status, 403, `${user.name}: ${res.text}`);
      assert.equal(code(res), "NOT_ALLOWED");
    }
    const collector = { _id: String(new mongoose.Types.ObjectId()), name: "Karim", role: "collector", status: "active" };
    assert.equal((await api("/api/food-history", collector)).status, 403);
  });

  test("a donor gets one page of their own records and per-unit totals", async () => {
    const res = await api("/api/food-history?limit=1", users.donor);
    assert.equal(res.status, 200, res.text);
    const { data } = res.body;
    assert.equal(data.total, 2);
    assert.equal(data.pages, 2);
    assert.equal(data.page, 1);
    assert.equal(data.limit, 1);
    assert.equal(data.records.length, 1);
    assert.equal(data.records[0].foodName, "Rice");
    assert.equal(data.records[0].donor.name, "Dana Donor");
    assert.equal(data.records[0].coordinator.name, "Hope Orphanage");
    assert.deepEqual(data.totals, [
      { unit: "kg", records: 2, delivered: 25, accepted: 15, distributed: 5, wasted: 2 }
    ]);
    assert.ok(!res.text.includes("@test.org"), "no email addresses are shared");
  });

  test("the server scopes each role, not the page", async () => {
    const hope = await api("/api/food-history", users.coordX);
    assert.equal(hope.status, 200, hope.text);
    assert.equal(hope.body.data.total, 2);
    assert.ok(hope.body.data.records.every((row) => row.coordinator.name === "Hope Orphanage"));

    const street = await api("/api/food-history", users.coordY);
    assert.equal(street.body.data.total, 2);
    assert.ok(street.body.data.records.every((row) => row.coordinator.name === "Street Meals"));

    const admin = await api("/api/food-history", users.admin);
    assert.equal(admin.body.data.total, 4);

    const sneaky = await api("/api/food-history?q=Vegetable", users.donor);
    assert.equal(sneaky.body.data.total, 0, "a donor can't search another donor's food");
  });

  test("bad search, dates, kind and pages are 400 with the reason", async () => {
    for (const query of [
      "kind=cooked",
      "from=2026-02-30",
      "to=12%20Dec",
      "from=2026-12-12&to=2026-12-01",
      "page=0",
      "limit=51",
      `q=${"x".repeat(121)}`
    ]) {
      const res = await api(`/api/food-history?${query}`, users.donor);
      assert.equal(res.status, 400, `${query}: ${res.text}`);
      assert.equal(code(res), "VALIDATION_ERROR", query);
      assert.ok(res.body.error.message, query);
    }
  });

  test("search, dates and kind work through the route, and an empty page is still a page", async () => {
    const rice = await api("/api/food-history?q=RICE", users.donor);
    assert.deepEqual(rice.body.data.records.map((row) => row.foodName), ["Rice"]);

    const oneDay = await api("/api/food-history?from=2026-12-08&to=2026-12-08", users.donor);
    assert.deepEqual(oneDay.body.data.records.map((row) => row.foodName), ["Rice"]);

    const wasted = await api("/api/food-history?kind=wasted", users.donor);
    assert.deepEqual(wasted.body.data.records.map((row) => row.foodName), ["Chicken biryani"]);
    assert.equal(wasted.body.data.records[0].parts.disposed, 2);

    const none = await api("/api/food-history?q=does-not-exist", users.donor);
    assert.equal(none.status, 200);
    assert.deepEqual(none.body.data.records, []);
    assert.deepEqual(none.body.data.totals, []);
    assert.equal(none.body.data.total, 0);
    assert.equal(none.body.data.pages, 0);
  });
});
