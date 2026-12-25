const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Provider = require("../models/Provider");
const Event = require("../models/Event");
const Booking = require("../models/Booking");
const BookingReview = require("../models/BookingReview");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { todayInDhaka, addDays } = require("../utils/availability");

// #101 Phase D: reviews of completed bookings. Nothing external is called.
const PASSWORD = "password123";
const DAY = addDays(todayInDhaka(), -3);

let mongod;
let server;
let base;
let venue;
let hidden;
let event;
let shift = 0;
const users = {};
const cookies = {};

// Calls the API as `who` (a key of cookies, or null for logged out).
async function call(method, path, who, body) {
  const headers = who ? { Cookie: `${COOKIE_NAME}=${cookies[who]}` } : {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

// A booking of `provider` for the host, completed unless told otherwise.
function booking(provider = venue, status = "completed") {
  shift += 1;
  return Booking.create({
    host: users.host._id, provider: provider._id, event: event._id, category: "venue", date: addDays(DAY, -shift), shift: "evening",
    guestCount: 100, price: 50000, status, active: false, holdsSlot: false,
    history: [{ action: "created", to: "pending", actor: users.host._id, actorRole: "host" }]
  });
}

const review = (b, body, who = "host") => call("POST", `/api/bookings/${b._id}/review`, who, body);

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_booking_reviews_test" });
  await BookingReview.syncIndexes();
  const passwordHash = await hashPassword(PASSWORD);
  for (const [key, role] of [["host", "host"], ["otherHost", "host"], ["vendor", "vendor"], ["hiddenVendor", "vendor"], ["admin", "admin"]]) {
    users[key] = await User.create({ name: `Rafi ${key}`, email: `${key.toLowerCase()}@reviews.example.com`, passwordHash, role, status: "active" });
  }
  const provider = (owner, status) => Provider.create({ owner: owner._id, name: `${owner.name} Co`, category: "venue", email: `biz.${owner.email}`, capacity: { minGuests: 10, maxGuests: 500 }, credential: { status } });
  venue = await provider(users.vendor, "approved");
  hidden = await provider(users.hiddenVendor, "pending");
  event = await Event.create({ owner: users.host._id, title: "Wedding", eventType: "wedding", eventDate: new Date(Date.now() + 30 * 864e5), division: "Dhaka", venue: "TBD", guestCount: 100, budget: 500000, organizers: ["Host"] });
  server = require("../app").listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  for (const key of Object.keys(users)) {
    const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: users[key].email, password: PASSWORD }) });
    cookies[key] = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
  }
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Booking.deleteMany({}), BookingReview.deleteMany({})]);
});

test("only the host of a completed booking can review it", async () => {
  const b = await booking();
  assert.equal((await review(b, { rating: 5 }, "otherHost")).status, 404);
  assert.equal((await review(b, { rating: 5 }, "vendor")).status, 403);
  assert.equal((await review(b, { rating: 5 }, null)).status, 401);
  assert.equal((await review(await booking(venue, "confirmed"), { rating: 5 })).body.error.code, "BOOKING_NOT_COMPLETED");
  const ok = await review(b, { rating: 4, comment: " Great hall " });
  assert.equal(ok.status, 201);
  assert.deepEqual([ok.body.data.rating, ok.body.data.comment, ok.body.data.host.name], [4, "Great hall", "Rafi"]);
});

test("one review per booking, even when sent together", async () => {
  const b = await booking();
  const results = await Promise.all([review(b, { rating: 5 }), review(b, { rating: 3 })]);
  assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
  assert.equal(await BookingReview.countDocuments(), 1);
});

test("rating is a whole number 1 to 5 and the comment at most 1000 characters", async () => {
  const b = await booking();
  for (const body of [{}, { rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: "5" }, { rating: 5, comment: "x".repeat(1001) }, { rating: 5, extra: 1 }]) {
    assert.equal((await review(b, body)).status, 400, JSON.stringify(body).slice(0, 40));
  }
});

test("reviews of an approved provider are public; a hidden one's are not", async () => {
  const b = await booking();
  await review(b, { rating: 5, comment: "Lovely" });
  for (const who of [null, "vendor", "otherHost"]) {
    const res = await call("GET", `/api/providers/${venue._id}/reviews`, who);
    assert.equal(res.body.data.reviews.length, 1, String(who));
  }
  assert.equal((await call("GET", `/api/bookings/${b._id}/review`, "host")).body.data.comment, "Lovely");
  assert.equal((await call("GET", `/api/bookings/${b._id}/review`, "otherHost")).status, 404);
  await review(await booking(hidden), { rating: 2 });
  assert.equal((await call("GET", `/api/providers/${hidden._id}/reviews`, null)).status, 404);
});

test("the provider profile shows the average rating and the review count", async () => {
  assert.deepEqual((await call("GET", `/api/providers/${venue._id}`, null)).body.data.rating, { average: null, count: 0 });
  for (const rating of [5, 4, 4]) await review(await booking(), { rating });
  assert.deepEqual((await call("GET", `/api/providers/${venue._id}`, null)).body.data.rating, { average: 4.3, count: 3 });
});

test("the profile's at a glance counts only completed bookings and gives the deposit share", async () => {
  await booking(venue, "completed");
  await booking(venue, "completed");
  await booking(venue, "cancelled");
  await booking(venue, "confirmed");
  const { glance } = (await call("GET", `/api/providers/${venue._id}`, null)).body.data;
  assert.equal(glance.completedBookings, 2);
  assert.equal(glance.depositPercent, 20);
  assert.ok(!Number.isNaN(Date.parse(glance.joinedAt)));
});

test("vendor cards in a search carry their star rating, and none without reviews", async () => {
  const card = async () => (await call("GET", "/api/search/providers?category=venue", null)).body.data.find((p) => p._id === String(venue._id));
  assert.deepEqual((await card()).rating, { average: null, count: 0 });
  for (const rating of [5, 4]) await review(await booking(), { rating });
  assert.deepEqual((await card()).rating, { average: 4.5, count: 2 });
});
