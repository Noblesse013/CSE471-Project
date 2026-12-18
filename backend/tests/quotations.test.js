const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Provider = require("../models/Provider");
const Event = require("../models/Event");
const Quotation = require("../models/Quotation");
const Notification = require("../models/Notification");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { todayInDhaka, addDays } = require("../utils/availability");
const { canTransition } = require("../utils/quotations");

// #101 Phase A: quotations and revisions. Nothing external is called: no user has Telegram linked,
// and TELEGRAM_BOT_TOKEN is cleared, so notify() only writes bell notifications.
const PASSWORD = "password123";
const DAY = addDays(todayInDhaka(), 30);

let mongod;
let server;
let base;
const users = {};
const cookies = {};
let venue;
let caterer;
let hiddenVendor;
let event;
let otherEvent;

// Logs in and returns the session cookie value.
async function login(email) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD })
  });
  assert.equal(res.status, 200, `login as ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

// Calls the API as `who` (a key of cookies, or null for logged out).
async function call(method, path, who, body) {
  const headers = {};
  if (who) headers.Cookie = `${COOKIE_NAME}=${cookies[who]}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

// Creates an approved, active provider owned by `owner`.
function makeProvider(owner, fields = {}) {
  return Provider.create({
    owner: owner._id,
    name: `${owner.name} Co`,
    category: "venue",
    email: `biz.${owner.email}`,
    capacity: { minGuests: 10, maxGuests: 500 },
    packages: [{ name: "Gold", pricingType: "per_guest", price: 400, minGuests: 50, maxGuests: 400 }],
    credential: { status: "approved" },
    ...fields
  });
}

// Creates an upcoming event owned by `owner`.
function makeEvent(owner, title) {
  return Event.create({
    owner: owner._id, title, eventType: "wedding", eventDate: new Date(`${DAY}T18:00:00+06:00`), division: "Dhaka",
    venue: "TBD", guestCount: 200, budget: 500000, organizers: [owner.name]
  });
}

// A host's quotation request body, with overrides.
const request = (fields = {}) => ({ eventId: String(event._id), providerId: String(venue._id), date: DAY, shift: "evening", guestCount: 200, ...fields });
const quoteBody = (fields = {}) => ({ price: 80000, inclusions: ["Hall", "Decor"], validUntil: addDays(todayInDhaka(), 10), note: "Best price", ...fields });

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_quotations_test" });
  await Quotation.syncIndexes();
  const passwordHash = await hashPassword(PASSWORD);
  const people = {
    host: "host", otherHost: "host", vendor: "vendor", catererVendor: "vendor", otherVendor: "vendor", hiddenVendor: "vendor", admin: "admin"
  };
  for (const [key, role] of Object.entries(people)) {
    users[key] = await User.create({ name: `Q ${key}`, email: `${key.toLowerCase()}@quotes.example.com`, passwordHash, role, status: "active" });
  }
  venue = await makeProvider(users.vendor);
  caterer = await makeProvider(users.catererVendor, { category: "caterer", capacity: { minGuests: 1, maxGuests: 1000 } });
  await makeProvider(users.otherVendor);
  hiddenVendor = await makeProvider(users.hiddenVendor, { credential: { status: "pending" } });
  event = await makeEvent(users.host, "Rafi Wedding");
  otherEvent = await makeEvent(users.otherHost, "Other Wedding");

  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  for (const key of Object.keys(people)) cookies[key] = await login(users[key].email);
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Quotation.deleteMany({}), Notification.deleteMany({})]);
});

// Requests a quotation as the host and returns it.
async function requested(fields) {
  const res = await call("POST", "/api/quotations", "host", request(fields));
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

// Requests a quotation and has the vendor answer it (version 1).
async function quoted(fields, quote) {
  const q = await requested(fields);
  const vendorKey = fields && fields.providerId === String(caterer._id) ? "catererVendor" : "vendor";
  const res = await call("POST", `/api/quotations/${q.id}/quote`, vendorKey, quoteBody(quote));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data;
}

describe("the transition table", () => {
  test("allows only the listed moves", () => {
    assert.equal(canTransition("requested", "quoted"), true);
    assert.equal(canTransition("quoted", "approved"), true);
    assert.equal(canTransition("requested", "approved"), false, "can't approve before a quote");
    assert.equal(canTransition("approved", "withdrawn"), false, "approved is final");
    assert.equal(canTransition("expired", "quoted"), false);
  });
});

describe("POST /api/quotations", () => {
  test("a host requests a quotation; the vendor is notified and history starts", async () => {
    const q = await requested({ packageId: String(venue.packages[0]._id), notes: "Need parking" });
    assert.equal(q.status, "requested");
    assert.equal(q.currentVersion, 0);
    assert.equal(q.provider.name, venue.name);
    assert.deepEqual([q.package.name, q.package.estimate], ["Gold", 80000], "package total copied from packageTotal");
    assert.equal(q.history.length, 1);
    assert.deepEqual([q.history[0].action, q.history[0].from, q.history[0].to, q.history[0].actorRole], ["requested", null, "requested", "host"]);
    assert.equal(await Notification.countDocuments({ user: users.vendor._id }), 1);
  });

  test("roles: logged out 401, vendor and admin 403", async () => {
    assert.equal((await call("POST", "/api/quotations", null, request())).status, 401);
    assert.equal((await call("POST", "/api/quotations", "vendor", request())).status, 403);
    assert.equal((await call("POST", "/api/quotations", "admin", request())).status, 403);
  });

  test("someone else's event answers 404", async () => {
    const res = await call("POST", "/api/quotations", "host", request({ eventId: String(otherEvent._id) }));
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, "EVENT_NOT_FOUND");
  });

  test("a provider that isn't bookable is refused with 409", async () => {
    const res = await call("POST", "/api/quotations", "host", request({ providerId: String(hiddenVendor._id) }));
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "VENDOR_NOT_BOOKABLE");
    assert.equal(await Quotation.countDocuments(), 0);
  });

  test("checks the date, shift, guests, capacity, package and availability", async () => {
    const cases = [
      [{ date: "2020-01-01" }, 400],
      [{ date: "2026-02-30" }, 400],
      [{ shift: "night" }, 400],
      [{ guestCount: 0 }, 400],
      [{ guestCount: 10.5 }, 400],
      [{ guestCount: 900 }, 409], // over the venue's capacity
      [{ packageId: String(new mongoose.Types.ObjectId()) }, 404],
      [{ packageId: String(venue.packages[0]._id), guestCount: 20 }, 409], // under the package minimum
      [{ price: 5 }, 400] // unknown field: prices never come from the host
    ];
    for (const [fields, status] of cases) {
      assert.equal((await call("POST", "/api/quotations", "host", request(fields))).status, status, JSON.stringify(fields));
    }
    await Provider.updateOne({ _id: venue._id }, { $push: { blackoutDates: { date: DAY, reason: "private" } } });
    try {
      const res = await call("POST", "/api/quotations", "host", request());
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, "PROVIDER_NOT_AVAILABLE");
    } finally {
      await Provider.updateOne({ _id: venue._id }, { $set: { blackoutDates: [] } });
    }
  });

  test("one open quotation per event and vendor, even with 10 simultaneous requests", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => call("POST", "/api/quotations", "host", request())));
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 409 && r.body.error.code === "QUOTATION_ALREADY_OPEN"));
    assert.equal(await Quotation.countDocuments(), 1);
  });

  test("after a withdrawal the host can ask the same vendor again", async () => {
    const q = await requested();
    assert.equal((await call("POST", `/api/quotations/${q.id}/withdraw`, "host", { reason: "Changed plans" })).status, 200);
    await requested();
    assert.equal(await Quotation.countDocuments(), 2, "the withdrawn one is kept");
  });
});

describe("vendor answers and revisions", () => {
  test("the vendor sends version 1; the host is notified", async () => {
    const q = await quoted();
    assert.equal(q.status, "quoted");
    assert.equal(q.currentVersion, 1);
    assert.deepEqual([q.latest.version, q.latest.price, q.latest.inclusions], [1, 80000, ["Hall", "Decor"]]);
    assert.equal(q.history.at(-1).action, "quoted");
    assert.equal(await Notification.countDocuments({ user: users.host._id }), 1);
  });

  test("only the vendor who owns the provider can answer; others get 404 or 403", async () => {
    const q = await requested();
    assert.equal((await call("POST", `/api/quotations/${q.id}/quote`, "otherVendor", quoteBody())).status, 404);
    assert.equal((await call("POST", `/api/quotations/${q.id}/quote`, "host", quoteBody())).status, 403);
    assert.equal((await call("POST", `/api/quotations/${q.id}/quote`, "admin", quoteBody())).status, 403);
  });

  test("the price must be whole taka and the validity a future day up to the event", async () => {
    const q = await requested();
    for (const body of [quoteBody({ price: 100.5 }), quoteBody({ price: -1 }), quoteBody({ price: "800" }), quoteBody({ validUntil: "2020-01-01" }), quoteBody({ validUntil: addDays(DAY, 1) })]) {
      assert.equal((await call("POST", `/api/quotations/${q.id}/quote`, "vendor", body)).status, 400, JSON.stringify(body));
    }
  });

  test("each revision is a new version; old versions are kept unchanged", async () => {
    const q = await quoted();
    const asked = await call("POST", `/api/quotations/${q.id}/revision-request`, "host", { note: "Can you include lighting?" });
    assert.equal(asked.status, 200);
    assert.equal(asked.body.data.status, "revision_requested");
    assert.equal(await Notification.countDocuments({ user: users.vendor._id }), 2, "request + revision request");

    const revised = await call("POST", `/api/quotations/${q.id}/quote`, "vendor", quoteBody({ price: 85000, inclusions: ["Hall", "Decor", "Lighting"] }));
    assert.equal(revised.status, 200);
    const data = revised.body.data;
    assert.equal(data.currentVersion, 2);
    assert.deepEqual(data.revisions.map((r) => [r.version, r.price]), [[1, 80000], [2, 85000]]);
    assert.equal(data.revisions[1].requestNote, "Can you include lighting?");
    assert.deepEqual(data.history.map((h) => h.action), ["requested", "quoted", "revision_requested", "revised"]);
  });

  test("a revision request needs a note and a quote to revise", async () => {
    const q = await requested();
    assert.equal((await call("POST", `/api/quotations/${q.id}/revision-request`, "host", { note: "x" })).status, 409, "nothing quoted yet");
    const withQuote = await quoted({ providerId: String(caterer._id) });
    assert.equal((await call("POST", `/api/quotations/${withQuote.id}/revision-request`, "host", {})).status, 400);
  });
});

describe("approving", () => {
  test("the host approves the latest version, which locks the quotation", async () => {
    const q = await quoted();
    const res = await call("POST", `/api/quotations/${q.id}/approve`, "host", { version: 1 });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "approved");
    assert.equal(res.body.data.approvedVersion, 1);
    assert.equal(res.body.data.history.at(-1).action, "approved");
    assert.equal(await Notification.countDocuments({ user: users.vendor._id }), 2, "request + approval");

    // Locked: no more revisions, quotes, rejections or withdrawals.
    for (const [path, who, body] of [
      ["revision-request", "host", { note: "More" }], ["quote", "vendor", quoteBody()], ["reject", "host", {}], ["withdraw", "host", {}], ["approve", "host", { version: 1 }]
    ]) {
      assert.equal((await call("POST", `/api/quotations/${q.id}/${path}`, who, body)).status, 409, path);
    }
  });

  test("only the latest version can be approved", async () => {
    const q = await quoted();
    await call("POST", `/api/quotations/${q.id}/revision-request`, "host", { note: "Cheaper?" });
    await call("POST", `/api/quotations/${q.id}/quote`, "vendor", quoteBody({ price: 75000 }));
    const old = await call("POST", `/api/quotations/${q.id}/approve`, "host", { version: 1 });
    assert.equal(old.status, 409);
    assert.equal(old.body.error.code, "NOT_LATEST_VERSION");
    assert.equal((await call("POST", `/api/quotations/${q.id}/approve`, "host", { version: 2 })).status, 200);
  });

  test("a version can't be approved while a revision is pending", async () => {
    const q = await quoted();
    await call("POST", `/api/quotations/${q.id}/revision-request`, "host", { note: "Cheaper?" });
    assert.equal((await call("POST", `/api/quotations/${q.id}/approve`, "host", { version: 1 })).status, 409);
  });

  test("approve and a revision request at the same time: exactly one wins", async () => {
    const q = await quoted();
    const [a, b] = await Promise.all([
      call("POST", `/api/quotations/${q.id}/approve`, "host", { version: 1 }),
      call("POST", `/api/quotations/${q.id}/revision-request`, "host", { note: "Wait" })
    ]);
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    const saved = await Quotation.findById(q.id).lean();
    assert.equal(saved.history.length, 3, "one history entry for the winner only");
  });

  test("an expired quote can't be approved and is marked expired with a system entry", async () => {
    const q = await quoted();
    await Quotation.updateOne({ _id: q.id }, { $set: { validUntil: addDays(todayInDhaka(), -1) } });
    const res = await call("POST", `/api/quotations/${q.id}/approve`, "host", { version: 1 });
    assert.equal(res.status, 409);
    const saved = await Quotation.findById(q.id).lean();
    assert.equal(saved.status, "expired");
    assert.equal(saved.open, false);
    assert.deepEqual([saved.history.at(-1).action, saved.history.at(-1).actorRole], ["expired", "system"]);
  });

  test("a vendor that stopped being bookable can't be approved", async () => {
    const q = await quoted();
    await Provider.updateOne({ _id: venue._id }, { $set: { isActive: false } });
    try {
      const res = await call("POST", `/api/quotations/${q.id}/approve`, "host", { version: 1 });
      assert.equal(res.status, 409);
      assert.equal(res.body.error.code, "VENDOR_NOT_BOOKABLE");
    } finally {
      await Provider.updateOne({ _id: venue._id }, { $set: { isActive: true } });
    }
  });
});

describe("rejecting and withdrawing", () => {
  test("the vendor declines a request; the host rejects a quote; both are kept with the reason", async () => {
    const q = await requested();
    const declined = await call("POST", `/api/quotations/${q.id}/reject`, "vendor", { reason: "Fully booked" });
    assert.equal(declined.status, 200);
    assert.deepEqual([declined.body.data.history.at(-1).actorRole, declined.body.data.history.at(-1).note], ["vendor", "Fully booked"]);

    const other = await quoted({ providerId: String(caterer._id) });
    assert.equal((await call("POST", `/api/quotations/${other.id}/reject`, "catererVendor", {})).status, 409, "the vendor can't reject its own quote");
    assert.equal((await call("POST", `/api/quotations/${other.id}/reject`, "host", { reason: "Too expensive" })).status, 200);
    assert.equal(await Quotation.countDocuments({ status: "rejected" }), 2);
  });
});

describe("reading and comparing", () => {
  test("the host compares quotes for an event, cheapest first, filtered by category", async () => {
    await quoted({ providerId: String(caterer._id) }, { price: 50000 });
    await quoted({}, { price: 90000 });
    const res = await call("GET", `/api/quotations?event=${event._id}`, "host");
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.map((q) => q.latest.price), [50000, 90000]);
    assert.ok(res.body.data[0].provider.name && res.body.data[0].latest.inclusions);
    const venues = await call("GET", `/api/quotations?event=${event._id}&category=venue`, "host");
    assert.deepEqual(venues.body.data.map((q) => q.provider.name), [venue.name]);
  });

  test("each side sees only its own; admins see all; others get 404", async () => {
    const q = await quoted();
    assert.equal((await call("GET", `/api/quotations/${q.id}`, "host")).status, 200);
    assert.equal((await call("GET", `/api/quotations/${q.id}`, "vendor")).status, 200);
    assert.equal((await call("GET", `/api/quotations/${q.id}`, "admin")).status, 200);
    assert.equal((await call("GET", `/api/quotations/${q.id}`, "otherHost")).status, 404);
    assert.equal((await call("GET", `/api/quotations/${q.id}`, "otherVendor")).status, 404);
    assert.equal((await call("GET", "/api/quotations/not-an-id", "host")).status, 404);
    assert.equal((await call("GET", `/api/quotations?event=${event._id}`, "otherHost")).status, 404, "someone else's event");
    assert.equal((await call("GET", "/api/quotations", "otherHost")).body.count, 0);
    assert.equal((await call("GET", "/api/quotations", "vendor")).body.count, 1);
    assert.equal((await call("GET", "/api/quotations", "otherVendor")).body.count, 0);
    assert.equal((await call("GET", "/api/quotations", "admin")).body.count, 1);
  });

  test("admins can read but not change", async () => {
    const q = await quoted();
    assert.equal((await call("POST", `/api/quotations/${q.id}/approve`, "admin", { version: 1 })).status, 403);
    assert.equal((await call("POST", `/api/quotations/${q.id}/reject`, "admin", {})).status, 403);
  });

  test("a failing notification never fails the action", async () => {
    const original = Notification.create;
    Notification.create = async () => { throw new Error("database hiccup"); };
    const errorLog = console.error;
    console.error = () => {};
    try {
      const res = await call("POST", "/api/quotations", "host", request());
      assert.equal(res.status, 201);
    } finally {
      Notification.create = original;
      console.error = errorLog;
    }
  });
});
