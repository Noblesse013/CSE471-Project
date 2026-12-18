const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Provider = require("../models/Provider");
const Event = require("../models/Event");
const Quotation = require("../models/Quotation");
const Booking = require("../models/Booking");
const Notification = require("../models/Notification");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { todayInDhaka, addDays } = require("../utils/availability");
const { canTransition } = require("../utils/bookings");

// #101 Phase B: bookings. Nothing external is called: no user has Telegram linked and
// TELEGRAM_BOT_TOKEN is cleared, so notify() only writes bell notifications.
const PASSWORD = "password123";
const DAY = addDays(todayInDhaka(), 30);

let mongod;
let server;
let base;
const users = {};
const cookies = {};
let venue;
let caterer;
let hidden;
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

// An approved quotation (version 2 approved at 85,000) for the host's event with `provider`.
function approvedQuotation(provider = venue, fields = {}) {
  const validUntil = addDays(todayInDhaka(), 5);
  return Quotation.create({
    host: users.host._id, event: event._id, provider: provider._id, category: provider.category, date: DAY, shift: "evening", guestCount: 200,
    status: "approved", open: false, currentVersion: 2, approvedVersion: 2, approvedAt: new Date(), validUntil,
    revisions: [{ version: 1, price: 90000, validUntil }, { version: 2, price: 85000, validUntil }],
    history: [{ action: "requested", to: "requested", actorRole: "host" }],
    ...fields
  });
}

// A booking body straight from the venue's Gold package.
const direct = (fields = {}) => ({
  eventId: String(event._id), providerId: String(venue._id), packageId: String(venue.packages[0]._id), date: DAY, shift: "evening", guestCount: 100, ...fields
});

// Books as `who` and expects 201; returns the booking view.
async function book(body, who = "host") {
  const res = await call("POST", "/api/bookings", who, body);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_bookings_test" });
  await Booking.syncIndexes();
  await Quotation.syncIndexes();
  const passwordHash = await hashPassword(PASSWORD);
  const people = { host: "host", otherHost: "host", vendor: "vendor", catererVendor: "vendor", otherVendor: "vendor", hiddenVendor: "vendor", admin: "admin" };
  for (const [key, role] of Object.entries(people)) {
    users[key] = await User.create({ name: `B ${key}`, email: `${key.toLowerCase()}@bookings.example.com`, passwordHash, role, status: "active" });
  }
  venue = await makeProvider(users.vendor);
  caterer = await makeProvider(users.catererVendor, { category: "caterer", capacity: { minGuests: 1, maxGuests: 1000 } });
  await makeProvider(users.otherVendor);
  hidden = await makeProvider(users.hiddenVendor, { credential: { status: "pending" } });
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
  await Promise.all([Booking.deleteMany({}), Quotation.deleteMany({}), Notification.deleteMany({})]);
});

describe("the transition table", () => {
  test("allows only the listed moves", () => {
    assert.equal(canTransition("pending", "confirmed"), true);
    assert.equal(canTransition("confirmed", "completed"), true);
    assert.equal(canTransition("pending", "completed"), false, "can't skip confirmation");
    assert.equal(canTransition("cancelled", "confirmed"), false);
    assert.equal(canTransition("completed", "cancelled"), false);
  });
});

describe("POST /api/bookings", () => {
  test("from an approved quotation: the price is the approved version's, the vendor is notified", async () => {
    const q = await approvedQuotation();
    const b = await book({ quotationId: String(q._id) });
    assert.deepEqual([b.status, b.price, b.quotationVersion, b.date, b.shift, b.guestCount], ["pending", 85000, 2, DAY, "evening", 200]);
    assert.equal(b.quotation, String(q._id));
    assert.deepEqual([b.history[0].action, b.history[0].to, b.history[0].actorRole], ["created", "pending", "host"]);
    assert.equal(await Notification.countDocuments({ user: users.vendor._id }), 1);
  });

  test("the browser can never set the price", async () => {
    const q = await approvedQuotation();
    assert.equal((await call("POST", "/api/bookings", "host", { quotationId: String(q._id), price: 1 })).status, 400);
    assert.equal((await call("POST", "/api/bookings", "host", direct({ price: 1 }))).status, 400);
    assert.equal(await Booking.countDocuments(), 0);
  });

  test("straight from a package: the price is the package total", async () => {
    const b = await book(direct({ guestCount: 150 }));
    assert.deepEqual([b.price, b.package.name, b.quotation], [60000, "Gold", null]); // 400 x 150
  });

  test("only an approved quotation of the host's own can be booked", async () => {
    const pending = await approvedQuotation(venue, { status: "quoted", open: true, approvedVersion: null });
    const res = await call("POST", "/api/bookings", "host", { quotationId: String(pending._id) });
    assert.deepEqual([res.status, res.body.error.code], [409, "QUOTATION_NOT_APPROVED"]);
    const mine = await approvedQuotation(caterer);
    assert.equal((await call("POST", "/api/bookings", "otherHost", { quotationId: String(mine._id) })).status, 404);
  });

  test("roles: logged out 401, vendor and admin 403; someone else's event 404", async () => {
    assert.equal((await call("POST", "/api/bookings", null, direct())).status, 401);
    assert.equal((await call("POST", "/api/bookings", "vendor", direct())).status, 403);
    assert.equal((await call("POST", "/api/bookings", "admin", direct())).status, 403);
    assert.equal((await call("POST", "/api/bookings", "host", direct({ eventId: String(otherEvent._id) }))).status, 404);
  });

  test("only bookable (verified) providers can be booked", async () => {
    const res = await call("POST", "/api/bookings", "host", direct({ providerId: String(hidden._id), packageId: String(hidden.packages[0]._id) }));
    assert.deepEqual([res.status, res.body.error.code], [409, "VENDOR_NOT_BOOKABLE"]);
  });

  test("checks the date, guests, capacity, blackout days and the package", async () => {
    const cases = [
      [direct({ date: "2026-02-30" }), 400],
      [direct({ date: "2020-01-01" }), 409],
      [direct({ shift: "night" }), 400],
      [direct({ guestCount: 900 }), 409],
      [direct({ guestCount: 20 }), 409], // under the package minimum
      [direct({ packageId: String(new mongoose.Types.ObjectId()) }), 404]
    ];
    for (const [body, status] of cases) assert.equal((await call("POST", "/api/bookings", "host", body)).status, status, JSON.stringify(body));
    await Provider.updateOne({ _id: venue._id }, { $push: { blackoutDates: { date: DAY, reason: "private" } } });
    try {
      const res = await call("POST", "/api/bookings", "host", direct());
      assert.deepEqual([res.status, res.body.error.code], [409, "PROVIDER_NOT_AVAILABLE"]);
    } finally {
      await Provider.updateOne({ _id: venue._id }, { $set: { blackoutDates: [] } });
    }
  });
});

describe("overlap prevention", () => {
  test("a venue can't be booked twice for the same day and shift; another shift is fine", async () => {
    await book(direct());
    const second = await call("POST", "/api/bookings", "otherHost", direct({ eventId: String(otherEvent._id) }));
    assert.deepEqual([second.status, second.body.error.code], [409, "SLOT_TAKEN"]);
    await book(direct({ shift: "afternoon" }));
  });

  test("10 simultaneous requests for one slot create exactly one booking", async () => {
    const results = await Promise.all(Array.from({ length: 10 }, () => call("POST", "/api/bookings", "host", direct())));
    assert.equal(results.filter((r) => r.status === 201).length, 1);
    assert.ok(results.filter((r) => r.status !== 201).every((r) => r.status === 409 && r.body.error.code === "SLOT_TAKEN"));
    assert.equal(await Booking.countDocuments(), 1);
  });

  test("the database refuses an overlap even if the code check is skipped", async () => {
    const b = await book(direct());
    const copy = await Booking.findById(b.id).lean();
    delete copy._id;
    await assert.rejects(Booking.create(copy), { code: 11000 });
  });

  test("a caterer can take several bookings for one shift", async () => {
    const pkg = String(caterer.packages[0]._id);
    await book(direct({ providerId: String(caterer._id), packageId: pkg }));
    await book(direct({ providerId: String(caterer._id), packageId: pkg, eventId: String(otherEvent._id) }), "otherHost");
  });

  test("a booked shift shows busy on the calendar and can't be quoted", async () => {
    await book(direct());
    const cal = await call("GET", `/api/providers/${venue._id}/availability?from=${DAY}&to=${DAY}`, "otherHost");
    assert.equal(cal.status, 200);
    assert.equal(cal.body.data.calendar[0].availableShifts.includes("evening"), false);
    const quote = await call("POST", "/api/quotations", "otherHost", { eventId: String(otherEvent._id), providerId: String(venue._id), date: DAY, shift: "evening", guestCount: 100 });
    assert.deepEqual([quote.status, quote.body.error.code], [409, "PROVIDER_NOT_AVAILABLE"]);
  });

  test("an approved quotation has only one active booking", async () => {
    const q = await approvedQuotation(caterer);
    await book({ quotationId: String(q._id) });
    const again = await call("POST", "/api/bookings", "host", { quotationId: String(q._id) });
    assert.deepEqual([again.status, again.body.error.code], [409, "QUOTATION_ALREADY_BOOKED"]);
  });
});

describe("confirming, declining, cancelling and completing", () => {
  test("the vendor confirms; the host is notified", async () => {
    const b = await book(direct());
    const res = await call("POST", `/api/bookings/${b.id}/confirm`, "vendor");
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "confirmed");
    assert.ok(res.body.data.confirmedAt);
    assert.equal(await Notification.countDocuments({ user: users.host._id }), 1);
  });

  test("only the provider's vendor confirms: other vendor 404, host 403", async () => {
    const b = await book(direct());
    assert.equal((await call("POST", `/api/bookings/${b.id}/confirm`, "otherVendor")).status, 404);
    assert.equal((await call("POST", `/api/bookings/${b.id}/confirm`, "host")).status, 403);
  });

  test("declining a pending booking needs a reason, frees the slot and is kept", async () => {
    const b = await book(direct());
    assert.equal((await call("POST", `/api/bookings/${b.id}/decline`, "vendor", {})).status, 400);
    const res = await call("POST", `/api/bookings/${b.id}/decline`, "vendor", { reason: "Hall under repair" });
    assert.equal(res.status, 200);
    assert.deepEqual([res.body.data.status, res.body.data.history.at(-1).action, res.body.data.cancellation.reason], ["cancelled", "declined", "Hall under repair"]);
    await book(direct({ eventId: String(otherEvent._id) }), "otherHost");
    assert.equal(await Booking.countDocuments(), 2);
  });

  test("cancelling records who, when and why, frees the slot and notifies the other side", async () => {
    const b = await book(direct());
    await call("POST", `/api/bookings/${b.id}/confirm`, "vendor");
    assert.equal((await call("POST", `/api/bookings/${b.id}/cancel`, "host", {})).status, 400, "a reason is required");
    const res = await call("POST", `/api/bookings/${b.id}/cancel`, "host", { reason: "Changed venue" });
    assert.equal(res.status, 200);
    const { cancellation, history } = res.body.data;
    assert.deepEqual([cancellation.by.name, cancellation.role, cancellation.reason], ["B host", "host", "Changed venue"]);
    assert.ok(cancellation.at);
    assert.deepEqual(history.map((h) => h.action), ["created", "confirmed", "cancelled"]);
    assert.deepEqual([history.at(-1).from, history.at(-1).to, history.at(-1).note], ["confirmed", "cancelled", "Changed venue"]);
    assert.equal(await Notification.countDocuments({ user: users.vendor._id }), 2, "booked + cancelled");

    await book(direct({ eventId: String(otherEvent._id) }), "otherHost");
    assert.equal((await call("GET", `/api/bookings/${b.id}`, "host")).body.data.status, "cancelled", "still readable");
  });

  test("the vendor can cancel too; cancelled and completed bookings can't change", async () => {
    const b = await book(direct());
    assert.equal((await call("POST", `/api/bookings/${b.id}/cancel`, "vendor", { reason: "Double booked" })).status, 200);
    for (const [path, who, body] of [["confirm", "vendor"], ["cancel", "host", { reason: "x" }], ["complete", "host"], ["decline", "vendor", { reason: "x" }]]) {
      assert.equal((await call("POST", `/api/bookings/${b.id}/${path}`, who, body)).status, 409, path);
    }
  });

  test("completing: only a confirmed booking, only after its day", async () => {
    const b = await book(direct());
    assert.equal((await call("POST", `/api/bookings/${b.id}/complete`, "host")).status, 409, "pending can't skip to completed");
    await call("POST", `/api/bookings/${b.id}/confirm`, "vendor");
    const early = await call("POST", `/api/bookings/${b.id}/complete`, "host");
    assert.deepEqual([early.status, early.body.error.code], [409, "TOO_EARLY"]);
    await Booking.updateOne({ _id: b.id }, { $set: { date: addDays(todayInDhaka(), -1) } });
    const done = await call("POST", `/api/bookings/${b.id}/complete`, "vendor");
    assert.equal(done.status, 200);
    assert.deepEqual([done.body.data.status, done.body.data.history.at(-1).actorRole], ["completed", "vendor"]);
    assert.equal((await Booking.findById(b.id).lean()).holdsSlot, false);
  });

  test("host and vendor cancelling at the same time: exactly one wins, one history entry", async () => {
    const b = await book(direct());
    const results = await Promise.all([
      call("POST", `/api/bookings/${b.id}/cancel`, "host", { reason: "No longer needed" }),
      call("POST", `/api/bookings/${b.id}/cancel`, "vendor", { reason: "Hall closed" })
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const saved = await Booking.findById(b.id).lean();
    assert.deepEqual(saved.history.map((h) => h.action), ["created", "cancelled"]);
  });
});

describe("reading", () => {
  test("host, other host, vendor, other vendor and admin", async () => {
    const b = await book(direct());
    assert.equal((await call("GET", `/api/bookings/${b.id}`, "host")).status, 200);
    assert.equal((await call("GET", `/api/bookings/${b.id}`, "vendor")).status, 200);
    assert.equal((await call("GET", `/api/bookings/${b.id}`, "admin")).status, 200);
    assert.equal((await call("GET", `/api/bookings/${b.id}`, "otherHost")).status, 404);
    assert.equal((await call("GET", `/api/bookings/${b.id}`, "otherVendor")).status, 404);
    assert.equal((await call("GET", "/api/bookings/not-an-id", "host")).status, 404);
    assert.equal((await call("GET", `/api/bookings/${b.id}`, null)).status, 401);
    const counts = {};
    for (const who of ["host", "otherHost", "vendor", "otherVendor", "admin"]) counts[who] = (await call("GET", "/api/bookings", who)).body.count;
    assert.deepEqual(counts, { host: 1, otherHost: 0, vendor: 1, otherVendor: 0, admin: 1 });
  });

  test("admins can read but not change", async () => {
    const b = await book(direct());
    assert.equal((await call("POST", `/api/bookings/${b.id}/confirm`, "admin")).status, 403);
    assert.equal((await call("POST", `/api/bookings/${b.id}/cancel`, "admin", { reason: "x" })).status, 403);
  });

  test("a failing notification never fails the action", async () => {
    const original = Notification.create;
    const errorLog = console.error;
    Notification.create = async () => { throw new Error("database hiccup"); };
    console.error = () => {};
    try {
      assert.equal((await call("POST", "/api/bookings", "host", direct())).status, 201);
    } finally {
      Notification.create = original;
      console.error = errorLog;
    }
  });
});
