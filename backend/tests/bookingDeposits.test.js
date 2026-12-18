const { test, before, after, beforeEach } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Provider = require("../models/Provider");
const Event = require("../models/Event");
const Booking = require("../models/Booking");
const Payment = require("../models/Payment");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { todayInDhaka, addDays } = require("../utils/availability");
const sslcommerz = require("../utils/sslcommerz");

// #101 Phase C: booking deposits through the shared checkout. sslcommerz.request is replaced, so
// SSLCOMMERZ is never called; the deposit is recorded only after the (mocked) validation.
const PASSWORD = "password123";
const DAY = addDays(todayInDhaka(), 30);
const ENV = { SSLCOMMERZ_STORE_ID: "teststore", SSLCOMMERZ_STORE_PASSWORD: "teststore@ssl", BACKEND_URL: "http://localhost:1024", CLIENT_URL: "http://localhost:5173" };
const realRequest = sslcommerz.request;

let mongod;
let server;
let base;
let venue;
let event;
const users = {};
const cookies = {};

// Calls the API as `who` (a key of cookies).
async function call(method, path, who, body) {
  const headers = { Cookie: `${COOKIE_NAME}=${cookies[who]}` };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

// Sends a gateway callback (success or ipn) for a payment.
const gateway = (kind, tranId, valId = "VAL-1") => fetch(`${base}/api/payments/sslcommerz/${kind}`, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ tran_id: tranId, val_id: valId, status: "VALID" }).toString(),
  redirect: "manual"
});

// A booking at 85,000 taka for the host.
async function booking(fields = {}) {
  return Booking.create({
    host: users.host._id, provider: venue._id, event: event._id, category: "venue", date: DAY, shift: "evening",
    guestCount: 100, price: 85000, status: "pending", active: true, holdsSlot: true,
    history: [{ action: "created", to: "pending", actor: users.host._id, actorRole: "host" }], ...fields
  });
}

// Starts the deposit checkout and returns its tranId.
async function startDeposit(b, who = "host") {
  const res = await call("POST", `/api/bookings/${b._id}/deposit`, who);
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.tranId;
}

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_booking_deposits_test" });
  await Promise.all([Booking.syncIndexes(), Payment.syncIndexes()]);
  const passwordHash = await hashPassword(PASSWORD);
  for (const [key, role] of [["host", "host"], ["otherHost", "host"], ["vendor", "vendor"]]) {
    users[key] = await User.create({ name: `D ${key}`, email: `${key.toLowerCase()}@deposits.example.com`, passwordHash, role, status: "active" });
  }
  venue = await Provider.create({ owner: users.vendor._id, name: "Venue Co", category: "venue", email: "biz@deposits.example.com", capacity: { minGuests: 10, maxGuests: 500 }, credential: { status: "approved" } });
  event = await Event.create({ owner: users.host._id, title: "Wedding", eventType: "wedding", eventDate: new Date(`${DAY}T18:00:00+06:00`), division: "Dhaka", venue: "TBD", guestCount: 100, budget: 500000, organizers: ["Host"] });
  server = require("../app").listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  for (const key of Object.keys(users)) {
    const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: users[key].email, password: PASSWORD }) });
    cookies[key] = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
  }
});

after(async () => {
  sslcommerz.request = realRequest;
  for (const key of Object.keys(ENV)) delete process.env[key];
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Booking.deleteMany({}), Payment.deleteMany({})]);
  Object.assign(process.env, ENV);
  sslcommerz.request = async (url) => {
    if (!url.includes("/validator/")) return { status: "SUCCESS", sessionkey: "S-1", GatewayPageURL: "https://sandbox.sslcommerz.com/test" };
    const payment = await Payment.findOne({ "gateway.valId": new URL(url).searchParams.get("val_id") });
    const amount = payment.amountBdt.toFixed(2);
    return { status: "VALID", tran_id: payment.tranId, val_id: payment.gateway.valId, amount, currency: "BDT", currency_type: "BDT", currency_amount: amount, bank_tran_id: "B-1", tran_date: "2026-12-11 10:00:00" };
  };
});

test("the server works out the deposit; the browser can't send an amount", async () => {
  const b = await booking();
  const tranId = await startDeposit(b);
  assert.equal((await Payment.findOne({ tranId })).amountBdt, 17000, "20% of 85,000");
  assert.equal((await call("POST", `/api/bookings/${b._id}/deposit`, "host", { amountBdt: 10 })).status, 400);
});

test("only the host's own pending or confirmed booking without a deposit", async () => {
  const b = await booking();
  assert.equal((await call("POST", `/api/bookings/${b._id}/deposit`, "otherHost")).status, 404);
  assert.equal((await call("POST", `/api/bookings/${b._id}/deposit`, "vendor")).status, 403);
  const cancelled = await booking({ status: "cancelled", active: false, holdsSlot: false, shift: "afternoon" });
  assert.equal((await call("POST", `/api/bookings/${cancelled._id}/deposit`, "host")).body.error.code, "BOOKING_NOT_ACTIVE");
  const paid = await booking({ shift: "morning", deposit: { amountBdt: 17000, tranId: "OLD", paidAt: new Date() } });
  assert.equal((await call("POST", `/api/bookings/${paid._id}/deposit`, "host")).body.error.code, "DEPOSIT_ALREADY_PAID");
});

test("recorded once after validation, even with repeated and simultaneous callbacks", async () => {
  const b = await booking();
  const tranId = await startDeposit(b);
  assert.equal((await Booking.findById(b._id)).deposit.tranId, null, "nothing before the gateway answers");
  await Promise.all([gateway("success", tranId), gateway("ipn", tranId), gateway("ipn", tranId)]);
  const view = (await call("GET", `/api/bookings/${b._id}`, "host")).body.data;
  assert.equal(view.deposit.amountBdt, 17000);
  assert.equal(view.deposit.balanceDue, 68000);
  assert.equal(view.price, 85000, "the price is unchanged");
  assert.equal(view.history.filter((h) => h.action === "deposit_paid").length, 1);
  const payment = await Payment.findOne({ tranId });
  assert.equal(payment.status, "paid");
  assert.equal(payment.fulfillmentError, null);
  assert.equal((await call("GET", `/api/payments/${tranId}`, "host")).body.data.returnPath, `/bookings/${b._id}`);
});

test("two checkouts: only the first paid one is recorded, the second is kept for review", async () => {
  const b = await booking();
  const first = await startDeposit(b);
  const second = await startDeposit(b);
  await gateway("success", first);
  await Payment.updateOne({ tranId: second }, { "gateway.valId": "VAL-2" });
  await gateway("success", second, "VAL-2");
  assert.equal((await Booking.findById(b._id)).deposit.tranId, first);
  assert.match((await Payment.findOne({ tranId: second })).fulfillmentError, /already paid/);
});

test("a payment for a booking cancelled meanwhile is kept for review, not recorded", async () => {
  const b = await booking();
  const tranId = await startDeposit(b);
  await call("POST", `/api/bookings/${b._id}/cancel`, "host", { reason: "Changed plans" });
  await gateway("success", tranId);
  const payment = await Payment.findOne({ tranId });
  assert.equal(payment.status, "paid");
  assert.match(payment.fulfillmentError, /already cancelled/);
  assert.equal((await Booking.findById(b._id)).deposit.tranId, null);
});

test("one payment can't record the deposit of two bookings", async () => {
  const b = await booking();
  const tranId = await startDeposit(b);
  await gateway("success", tranId);
  const other = await booking({ shift: "afternoon" });
  await assert.rejects(Booking.updateOne({ _id: other._id }, { "deposit.tranId": tranId }), { code: 11000 });
});
