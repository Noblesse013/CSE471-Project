const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Event = require("../models/Event");
const Subscription = require("../models/Subscription");
const Notification = require("../models/Notification");
const notifier = require("../utils/notify");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { getPlan } = require("../utils/planLimits");

// #81 Plan expiry: records stay readable after a plan ends, and the daily job marks ended plans
// expired and sends one reminder. Nothing external is called (TELEGRAM_BOT_TOKEN is cleared).
const PASSWORD = "password123";
const SECRET = "test-cron-secret";
const DAY = 24 * 60 * 60 * 1000;
const realNotify = notifier.notify;

let mongod;
let server;
let base;
let host;
let cookie;

// Calls the API as the host, or with a cron secret header.
async function call(method, path, { body, secret } = {}) {
  const headers = secret === undefined ? { Cookie: `${COOKIE_NAME}=${cookie}` } : { Authorization: `Bearer ${secret}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

const runJob = () => call("GET", "/api/cron/plan-expiry", { secret: SECRET });

// A subscription for `user` from `startDays` to `endDays` days from now.
const sub = (user, plan, startDays, endDays, fields = {}) => Subscription.create({
  user: user._id, plan, startsAt: new Date(Date.now() + startDays * DAY), endsAt: new Date(Date.now() + endDays * DAY), ...fields
});

// An upcoming published event for the host.
const makeEvent = (title) => Event.create({
  owner: host._id, title, eventType: "wedding", eventDate: new Date(Date.now() + 40 * DAY), division: "Dhaka",
  venue: "TBD", guestCount: 100, budget: 100000, organizers: ["Host"], status: "published"
});

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN"]) delete process.env[key];
  process.env.CRON_SECRET = SECRET;
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_plan_expiry_test" });
  host = await User.create({ name: "Expiry Host", email: "host@expiry.example.com", passwordHash: await hashPassword(PASSWORD), role: "host", status: "active" });
  server = require("../app").listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: host.email, password: PASSWORD }) });
  cookie = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
});

after(async () => {
  delete process.env.CRON_SECRET;
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  notifier.notify = realNotify;
  await Promise.all([Event.deleteMany({}), Subscription.deleteMany({}), Notification.deleteMany({})]);
});

test("an ended Plus plan counts as Starter on every call, with no job run", async () => {
  await sub(host, "plus", -31, -1);
  assert.equal((await getPlan(host)).key, "starter");
  assert.equal(await Subscription.currentFor(host._id), null);
});

test("after the plan ends, all records stay readable; only new events follow Starter", async () => {
  await sub(host, "plus", -31, -1);
  const events = [await makeEvent("One"), await makeEvent("Two"), await makeEvent("Three")];
  assert.equal((await call("GET", "/api/events")).body.data.length, 3);
  for (const event of events) {
    assert.equal((await call("GET", `/api/events/${event._id}`)).status, 200);
    assert.equal((await call("GET", `/api/events/${event._id}/contributions`)).status, 200);
    assert.equal((await call("GET", `/api/events/${event._id}/report`)).status, 200);
  }
  assert.equal((await call("GET", "/api/food-history")).status, 200);
  const created = await call("POST", "/api/events", {
    body: { title: "Four", eventType: "wedding", eventDate: new Date(Date.now() + 50 * DAY).toISOString(), division: "Dhaka", venue: "TBD", guestCount: 100, budget: 100000, organizers: ["Host"] }
  });
  assert.equal(created.body.error.code, "PLAN_LIMIT_REACHED");
  assert.equal(created.status, 403);
  assert.match(created.body.error.message, /Starter plan allows 1 /);
});

test("the cron needs the secret", async () => {
  assert.equal((await call("GET", "/api/cron/plan-expiry", { secret: "" })).status, 401);
  assert.equal((await call("GET", "/api/cron/plan-expiry", { secret: "wrong" })).status, 401);
});

test("marks ended plans expired once, keeps running and scheduled ones, safe when run together", async () => {
  const ended = await sub(host, "plus", -31, -1);
  const running = await sub(host, "pro", -1, 10);
  const scheduled = await sub(host, "plus", 10, 40);
  const runs = await Promise.all([runJob(), runJob(), runJob()]);
  assert.equal(runs.reduce((n, r) => n + r.body.data.expired, 0), 1);
  assert.equal((await Subscription.findById(ended._id)).status, "expired");
  assert.equal((await Subscription.findById(running._id)).status, "active");
  assert.equal((await Subscription.findById(scheduled._id)).status, "active");
  assert.equal((await runJob()).body.data.expired, 0, "a second run changes nothing");
  assert.equal(await Subscription.countDocuments(), 3, "nothing deleted");
});

test("expiry notice goes out once, and only when the user is now on Starter", async () => {
  await sub(host, "plus", -31, -1);
  await Promise.all([runJob(), runJob()]);
  assert.equal(await Notification.countDocuments({ message: /Your plan ended/ }), 1);
});

test("the ends-soon reminder is sent once, within 3 days only", async () => {
  const soon = await sub(host, "plus", -28, 2);
  await sub(host, "pro", -1, 20);
  await Promise.all([runJob(), runJob()]);
  await runJob();
  const notes = await Notification.find({ message: /ends on/ });
  assert.equal(notes.length, 1);
  assert.match(notes[0].message, /^Your Plus plan ends on \d{4}-\d{2}-\d{2}\. Renew to keep your limits\.$/);
  assert.ok((await Subscription.findById(soon._id)).reminderSentAt);
});

test("no reminder when a scheduled plan starts at the end", async () => {
  const current = await sub(host, "pro", -28, 2);
  await Subscription.create({ user: host._id, plan: "plus", startsAt: current.endsAt });
  await runJob();
  assert.equal(await Notification.countDocuments({ message: /ends on/ }), 0);
});

test("a failing notification doesn't fail the job", async () => {
  await sub(host, "plus", -28, 2);
  notifier.notify = async () => { throw new Error("bell down"); };
  const res = await runJob();
  assert.equal(res.status, 200);
  assert.equal(res.body.data.reminded, 1);
});
