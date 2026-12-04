const { test, before, after, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { seedAll, DEMO_ADMIN } = require("../scripts/seedAll");
const User = require("../models/User");
const { COOKIE_NAME } = require("../middleware/session");

// The admin dashboard's overview (GET /api/admin/overview), on the full demo data.
let mongod;
let server;
let base;
const PASSWORD = process.env.SEED_USER_PASSWORD || "password123";

async function login(email) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD })
  });
  assert.equal(res.status, 200, `login as ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

async function overview(cookie) {
  const res = await fetch(`${base}/api/admin/overview`, { headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {} });
  return { status: res.status, body: await res.json() };
}

before(async () => {
  for (const key of ["ADMIN_NAME", "ADMIN_EMAIL", "ADMIN_PASSWORD", "NODE_ENV"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_admin_overview_test" });
  await seedAll({ log: () => {} });
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("GET /api/admin/overview", () => {
  test("only admins: logged out 401, other roles 403", async () => {
    assert.equal((await overview()).status, 401);
    for (const email of ["event.host@example.com", "food.donor@example.com", "hope.orphanage@example.com", "bookings@grandhall.example.com"]) {
      assert.equal((await overview(await login(email))).status, 403, email);
    }
  });

  test("counts users by role, status and coordinator type, matching the database", async () => {
    const { status, body } = await overview(await login(DEMO_ADMIN.email));
    assert.equal(status, 200);
    const { users } = body.data;
    assert.equal(users.total, await User.countDocuments());
    for (const role of User.ROLES) assert.equal(users.byRole[role], await User.countDocuments({ role }), role);
    assert.equal(users.byRole.coordinator, 3);
    assert.equal(users.coordinators.orphanage + users.coordinators.outreach, 3);
    assert.equal(users.pendingByRole.coordinator, 1, "the waiting coordinator");
    const weekAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
    assert.equal(users.newThisWeek, await User.countDocuments({ createdAt: { $gte: weekAgo } }));
  });

  test("covers events, vendors and surplus food from the demo data", async () => {
    const { body } = await overview(await login(DEMO_ADMIN.email));
    const { events, vendors, food } = body.data;
    assert.ok(events.total >= 5);
    assert.equal(events.byStatus.completed >= 1, true);
    assert.equal(vendors.total, 4);
    assert.equal(vendors.byCredential.approved, 3);
    assert.equal(vendors.byCredential.pending, 1);
    assert.ok(vendors.packages.active > 0);
    assert.ok(food.posts.openNow >= 2, "the biryani and the meal boxes");
    assert.ok(food.requests.waiting >= 1, "Hope's 20 kg request");
    assert.deepEqual(food.reserved, { kg: 0, other: {} }, "nothing reserved yet");
    assert.deepEqual(food.held, { kg: 0, other: {} }, "nothing held yet");
    const shown = Object.values(food.posts.byShownStatus).reduce((x, y) => x + y, 0);
    assert.equal(shown, food.posts.total, "the shown statuses add up to every post");
  });

  test("the activity log is newest first, up to 25 of each kind, and never includes passwords or emails", async () => {
    const { body } = await overview(await login(DEMO_ADMIN.email));
    const { activity } = body.data;
    assert.ok(activity.length > 0 && activity.length <= 100);
    for (const kind of ["signup", "food_post", "event"]) assert.ok(activity.some((a) => a.kind === kind), kind);
    for (const kind of ["signup", "food_post", "reservation", "event"]) {
      assert.ok(activity.filter((a) => a.kind === kind).length <= 25, kind);
    }
    for (let i = 1; i < activity.length; i++) assert.ok(new Date(activity[i - 1].at) >= new Date(activity[i].at));
    const text = JSON.stringify(body);
    assert.doesNotMatch(text, /passwordHash|@example\.com/);
  });

  test("the timeline has one entry per day for 14 days, oldest first, and adds up to what was created", async () => {
    const { body } = await overview(await login(DEMO_ADMIN.email));
    const { timeline } = body.data;
    assert.equal(timeline.days, 14);
    for (const key of ["signups", "foodPosts", "reservations", "events"]) {
      const days = timeline[key];
      assert.equal(days.length, 14, key);
      for (let i = 1; i < days.length; i++) assert.ok(days[i - 1].date < days[i].date, `${key} oldest first`);
    }
    const since = new Date(`${timeline.signups[0].date}T00:00:00+06:00`);
    const sum = (days) => days.reduce((total, d) => total + d.n, 0);
    assert.equal(sum(timeline.signups), await User.countDocuments({ createdAt: { $gte: since } }));
  });
});
