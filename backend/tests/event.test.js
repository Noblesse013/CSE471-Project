const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { IDS, DEMO_HOST, seedEvent } = require("../scripts/seedEvent");
const { COOKIE_NAME } = require("../middleware/session");
const User = require("../models/User");
const Event = require("../models/Event");
const Expense = require("../models/Expense");
const Contribution = require("../models/Contribution");
const Notification = require("../models/Notification");
const { splitCents } = require("../controllers/eventFinanceController");
const { usePlans, restorePlans } = require("./helpers/plans");

let mongod;
let server;
let base;
// Session cookie of the demo host who owns the seeded events. Sent by api() unless told otherwise.
let hostCookie;

const E = Object.fromEntries(Object.entries(IDS.events).map(([k, v]) => [k, String(v)]));
const C = Object.fromEntries(Object.entries(IDS.contributions).map(([k, v]) => [k, String(v)]));
const MISSING_ID = "0123456789abcdef01234567";
const DAY = 24 * 60 * 60 * 1000;
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString();

// cookie: whose session to send (default: the demo host). Pass null to call without logging in.
async function api(method, path, body, { raw, cookie = hostCookie } = {}) {
  const hasBody = body !== undefined || raw !== undefined;
  const headers = hasBody ? { "Content-Type": "application/json" } : {};
  if (cookie) headers.Cookie = `${COOKIE_NAME}=${cookie}`;
  const res = await fetch(base + path, {
    method,
    headers,
    body: raw !== undefined ? raw : hasBody ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  return { status: res.status, body: json };
}

const code = (res) => res.body && res.body.error && res.body.error.code;

const newEvent = (overrides = {}) => ({
  title: "Graduation Dinner",
  eventType: "community",
  eventDate: inDays(21),
  division: "dhaka",
  venue: "Gulshan Club, Dhaka",
  guestCount: 50,
  budget: 100000,
  organizers: ["Tareq Sujat", "Rumana Akter"],
  menu: [
    { name: "Beef tehari", portionPerGuest: 0.3, unit: "kg", dietaryTags: ["halal"] },
    { name: "Lemonade", category: "drink", portionPerGuest: 0.25, unit: "litre", dietaryTags: ["vegan"] }
  ],
  ...overrides
});

const rsvp = (overrides = {}) => ({ guestName: "Test Guest", contact: "guest@example.com", response: "yes", partySize: 2, ...overrides });

before(async () => {
  // These tests create many events for the demo host and aren't about plan limits
  // (tests/activeEvents.test.js is), so the host gets room for as many active events as needed.
  usePlans(() => "roomy");
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_event_test" });
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  await seedEvent({ log: () => {} });
  hostCookie = await login(DEMO_HOST.email, "password123");
});

// Registers (if needed) and logs in; returns the session cookie.
async function login(email, password) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password })
  });
  assert.equal(res.status, 200, `login as ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

async function registerAs(email, role = "host") {
  const res = await fetch(`${base}/api/auth/register`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Other User", email, password: "other-password", confirmPassword: "other-password", role })
  });
  assert.equal(res.status, 201, `register ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

after(async () => {
  restorePlans();
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  // Only this feature's collections are cleared.
  await Promise.all([
    Event.deleteMany({}), Expense.deleteMany({}), Contribution.deleteMany({}),
    User.deleteMany({ email: { $ne: DEMO_HOST.email } })
  ]);
  await seedEvent({ log: () => {} });
});

describe("event seed script", () => {
  test("is idempotent, and reset restores only seeded records", async () => {
    const counts = async () => [await Event.countDocuments(), await Expense.countDocuments(), await Contribution.countDocuments()];
    const first = await counts();
    await seedEvent({ log: () => {} });
    assert.deepEqual(await counts(), first);

    const mine = await api("POST", "/api/events", newEvent());
    await api("PATCH", `/api/events/${E.E02}`, { guestCount: 45 });
    await api("POST", `/api/events/${E.E01}/expenses`, { title: "Test", category: "other", amount: 100, paidBy: "Arif Hossain", splitType: "equal" });

    await seedEvent({ reset: true, log: () => {} });
    assert.equal((await Event.findById(E.E02)).guestCount, 40);
    assert.equal(await Expense.countDocuments({ event: E.E01 }), 4);
    assert.ok(await Event.findById(mine.body.data._id), "events created through the API must survive a reset");
  });
});

describe("Feature 1: events, invitations, RSVPs and food plan", () => {
  test("POST /api/events creates a draft and plans food for the guest count", async () => {
    const res = await api("POST", "/api/events", newEvent());
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, "draft");
    assert.equal(res.body.data.division, "Dhaka");
    assert.equal(res.body.data.menu[0].plannedQuantity, 15);
    assert.equal(res.body.data.menu[1].plannedQuantity, 12.5);
    assert.equal(res.body.data.history[0].type, "created");
  });

  test("POST /api/events validates input", async () => {
    const bad = [
      newEvent({ title: undefined }),
      newEvent({ eventDate: "2001-01-01" }),
      newEvent({ eventDate: "not a date" }),
      newEvent({ division: "Narnia" }),
      newEvent({ guestCount: 0 }),
      newEvent({ guestCount: 2.5 }),
      newEvent({ budget: "5000" }),
      newEvent({ organizers: [] }),
      newEvent({ menu: [{ name: "Rice", portionPerGuest: 0.2, unit: "bucket" }] }),
      newEvent({ menu: [{ name: "Rice", portionPerGuest: 0.2, unit: "kg" }, { name: "rice", portionPerGuest: 0.1, unit: "kg" }] }),
      newEvent({ status: "published" })
    ];
    for (const body of bad) {
      const res = await api("POST", "/api/events", body);
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.success, false);
    }
    const nested = await api("POST", "/api/events", newEvent({ menu: [{ name: "Rice", unit: "kg" }] }));
    assert.match(nested.body.error.message, /^menu\[0\]: portionPerGuest is required/);
    assert.equal(code(await api("POST", "/api/events", undefined, { raw: "{\"title\": " })), "MALFORMED_JSON");
  });

  test("GET /api/events lists, filters and validates filters", async () => {
    const all = await api("GET", "/api/events");
    assert.equal(all.status, 200);
    assert.equal(all.body.count, 5);
    assert.equal(all.body.data[0].rsvps, undefined, "list hides full RSVP lists");
    assert.ok(all.body.data[0].rsvpSummary);

    const published = await api("GET", "/api/events?status=published");
    assert.deepEqual(published.body.data.map((e) => e._id).sort(), [E.E01, E.E05].sort());
    assert.equal((await api("GET", "/api/events?division=Sylhet")).body.count, 1);
    assert.equal((await api("GET", "/api/events?q=wedding")).body.data[0]._id, E.E01);
    assert.equal((await api("GET", "/api/events?q=((")).body.count, 0, "search text is not treated as a regex");
    assert.ok((await api("GET", "/api/events?upcoming=true")).body.data.every((e) => new Date(e.eventDate) >= new Date()));

    assert.equal((await api("GET", "/api/events?status=finished")).status, 400);
    assert.equal((await api("GET", "/api/events?q=a")).status, 400);
  });

  test("GET /api/events/:id returns the event with an RSVP summary; 400 bad id; 404 missing", async () => {
    const res = await api("GET", `/api/events/${E.E01}`);
    assert.equal(res.status, 200);
    assert.deepEqual(
      { ...res.body.data.rsvpSummary },
      { expectedGuests: 150, replies: 6, attending: 14, maybe: 2, declined: 2, awaitingReply: 132, rsvpStatus: "open" }
    );
    assert.equal(code(await api("GET", "/api/events/abc")), "INVALID_ID");
    assert.equal(code(await api("GET", `/api/events/${MISSING_ID}`)), "EVENT_NOT_FOUND");
  });

  test("PATCH /api/events/:id updates details and records the change history", async () => {
    const res = await api("PATCH", `/api/events/${E.E02}`, { guestCount: 55, budget: 75000, eventDate: inDays(15) });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.guestCount, 55);
    assert.equal(res.body.foodPlanNeedsUpdate, true);
    const entry = res.body.data.history.at(-1);
    assert.equal(entry.type, "updated");
    assert.deepEqual(entry.changes.find((c) => c.field === "guestCount"), { field: "guestCount", from: 40, to: 55 });

    const same = await api("PATCH", `/api/events/${E.E02}`, { guestCount: 55 });
    assert.equal(same.body.message, "Nothing changed.");
  });

  test("PATCH /api/events/:id: 400 for bad input, 404, 409 for locked events and rule conflicts", async () => {
    assert.equal((await api("PATCH", `/api/events/${E.E02}`, {})).status, 400);
    assert.equal((await api("PATCH", `/api/events/${E.E02}`, { title: "" })).status, 400);
    assert.equal(code(await api("PATCH", `/api/events/${E.E02}`, { status: "published" })), "VALIDATION_ERROR");
    assert.equal((await api("PATCH", `/api/events/${MISSING_ID}`, { budget: 1 })).status, 404);

    assert.equal(code(await api("PATCH", `/api/events/${E.E03}`, { budget: 1 })), "EVENT_LOCKED");
    assert.equal(code(await api("PATCH", `/api/events/${E.E04}`, { budget: 1 })), "EVENT_LOCKED");
    // 16 guests already said yes or maybe to E01.
    assert.equal(code(await api("PATCH", `/api/events/${E.E01}`, { guestCount: 10 })), "GUEST_COUNT_TOO_LOW");
    // E01's RSVP deadline is in 20 days, so the event cannot move to 10 days from now.
    assert.equal(code(await api("PATCH", `/api/events/${E.E01}`, { eventDate: inDays(10) })), "DEADLINE_AFTER_EVENT");
    assert.equal(code(await api("PATCH", `/api/events/${E.E01}`, { organizers: ["Arif Hossain"] })), "ORGANIZER_HAS_EXPENSES");
  });

  test("GET /api/events/:id gives the owner the share link, which keeps working (#12)", async () => {
    const before = await api("GET", `/api/events/${E.E02}`);
    assert.equal(before.body.data.sharePath, null, "no link before the invitation exists");
    assert.equal(before.body.data.inviteToken, undefined, "the raw token field is never sent");

    const saved = await api("PUT", `/api/events/${E.E02}/invitation`, {
      template: "floral", message: "Hi {guest}, join us for {title}!", rsvpDeadline: inDays(10)
    });
    const after = await api("GET", `/api/events/${E.E02}`);
    assert.equal(after.body.data.sharePath, saved.body.data.sharePath);
    assert.match(after.body.data.sharePath, /^\/invite\/[A-Za-z0-9_-]{20,}$/);
    assert.equal((await api("GET", `/api/invitations/${after.body.data.sharePath.split("/").pop()}`, undefined, { cookie: null })).status, 200);
    assert.equal(after.body.data.inviteToken, undefined);

    // Editing the invitation again (e.g. adding a cover) keeps the same link working.
    const edited = await api("PUT", `/api/events/${E.E02}/invitation`, {
      template: "modern", message: "Hi {guest}, see you at {title}!", rsvpDeadline: inDays(10), coverImage: "https://example.com/cover.png"
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.data.sharePath, saved.body.data.sharePath, "saving again does not change the link");
    const guestView = await api("GET", `/api/invitations/${saved.body.data.sharePath.split("/").pop()}`, undefined, { cookie: null });
    assert.equal(guestView.status, 200);
    assert.equal(guestView.body.data.coverImage, "https://example.com/cover.png");
  });

  test("PUT /api/events/:id/invitation saves the template and renders a preview", async () => {
    const res = await api("PUT", `/api/events/${E.E02}/invitation`, {
      template: "modern",
      message: "Hi {guest}! Join us for {title} at {venue}. RSVP by {deadline}.",
      rsvpDeadline: inDays(10)
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.invitation.template, "modern");
    assert.match(res.body.data.preview, /^Hi Guest! Join us for Ayaan's 5th Birthday Party at Rooftop Garden/);

    const good = { template: "modern", message: "Join us for {title}!", rsvpDeadline: inDays(10) };
    assert.equal((await api("PUT", `/api/events/${E.E02}/invitation`, { ...good, template: "neon" })).status, 400);
    // The illustrated collection saves the same way.
    const collection = await api("PUT", `/api/events/${E.E02}/invitation`, { ...good, template: "balloon_party" });
    assert.equal(collection.status, 200);
    assert.equal(collection.body.data.invitation.template, "balloon_party");
    assert.equal((await api("PUT", `/api/events/${E.E02}/invitation`, { ...good, message: "Hello {nickname}, welcome!" })).status, 400);
    assert.equal((await api("PUT", `/api/events/${E.E02}/invitation`, { ...good, rsvpDeadline: inDays(-1) })).status, 400);
    assert.equal((await api("PUT", `/api/events/${E.E02}/invitation`, { ...good, rsvpDeadline: inDays(20) })).status, 400, "deadline after the event");
    assert.equal((await api("PUT", `/api/events/${MISSING_ID}/invitation`, good)).status, 404);
    assert.equal(code(await api("PUT", `/api/events/${E.E04}/invitation`, good)), "EVENT_LOCKED");
  });

  test("PATCH /api/events/:id/status follows the allowed transitions", async () => {
    // A draft needs an invitation before it can be published.
    assert.equal(code(await api("PATCH", `/api/events/${E.E02}/status`, { status: "published" })), "INVITATION_MISSING");
    await api("PUT", `/api/events/${E.E02}/invitation`, { template: "classic", message: "Join us for {title}!", rsvpDeadline: inDays(10) });
    const published = await api("PATCH", `/api/events/${E.E02}/status`, { status: "published" });
    assert.equal(published.status, 200);
    assert.equal(published.body.data.status, "published");

    // Skipping or going back is not allowed; completed/cancelled are final.
    assert.equal(code(await api("PATCH", `/api/events/${E.E02}/status`, { status: "draft" })), "INVALID_TRANSITION");
    assert.equal(code(await api("PATCH", `/api/events/${E.E03}/status`, { status: "cancelled", reason: "x" })), "INVALID_TRANSITION");
    assert.equal(code(await api("PATCH", `/api/events/${E.E04}/status`, { status: "published" })), "INVALID_TRANSITION");
    // An event can only be completed after it has happened.
    assert.equal(code(await api("PATCH", `/api/events/${E.E01}/status`, { status: "completed" })), "EVENT_NOT_HELD_YET");
    const done = await api("PATCH", `/api/events/${E.E05}/status`, { status: "completed" });
    assert.equal(done.status, 200);
    assert.deepEqual(done.body.data.history.at(-1).changes[0], { field: "status", from: "published", to: "completed" });

    // Cancelling needs a reason.
    assert.equal((await api("PATCH", `/api/events/${E.E01}/status`, { status: "cancelled" })).status, 400);
    const cancelled = await api("PATCH", `/api/events/${E.E01}/status`, { status: "cancelled", reason: "Family emergency" });
    assert.equal(cancelled.body.data.cancellationReason, "Family emergency");

    assert.equal((await api("PATCH", `/api/events/${E.E01}/status`, {})).status, 400);
    assert.equal((await api("PATCH", `/api/events/${E.E01}/status`, { status: "archived" })).status, 400);
    assert.equal((await api("PATCH", `/api/events/${MISSING_ID}/status`, { status: "published" })).status, 404);
  });

  test("simultaneous status changes: only one succeeds", async () => {
    const results = await Promise.all([
      api("PATCH", `/api/events/${E.E05}/status`, { status: "completed" }),
      api("PATCH", `/api/events/${E.E05}/status`, { status: "cancelled", reason: "Rain" })
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal((await Event.findById(E.E05)).history.filter((h) => h.type === "status_changed").length, 2);
  });

  test("POST /api/events/:id/rsvps records a reply, updates it on a second reply, and reports attendance", async () => {
    const first = await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ dietaryNeeds: ["vegan"] }));
    assert.equal(first.status, 201);
    assert.equal(first.body.data.attendance.attending, 16);
    assert.equal(first.body.data.foodPlanNeedsUpdate, true);

    const again = await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ contact: "  GUEST@example.com ", response: "no" }));
    assert.equal(again.status, 200);
    assert.equal(again.body.message, "RSVP updated.");
    assert.equal(again.body.data.attendance.attending, 14);
    assert.equal(again.body.data.attendance.declined, 4);
    assert.equal((await Event.findById(E.E01)).rsvps.length, 7, "no duplicate reply for the same contact");
  });

  test("POST /api/events/:id/rsvps: 400 bad input, 404, 409 when not open, closed or full", async () => {
    assert.equal((await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ response: "perhaps" }))).status, 400);
    assert.equal((await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ contact: "not-a-contact" }))).status, 400);
    assert.equal((await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ partySize: 11 }))).status, 400);
    assert.equal((await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ dietaryNeeds: ["keto"] }))).status, 400);
    assert.equal((await api("POST", `/api/events/${MISSING_ID}/rsvps`, rsvp())).status, 404);

    assert.equal(code(await api("POST", `/api/events/${E.E02}/rsvps`, rsvp())), "EVENT_NOT_OPEN");
    assert.equal(code(await api("POST", `/api/events/${E.E04}/rsvps`, rsvp())), "EVENT_NOT_OPEN");
    assert.equal(code(await api("POST", `/api/events/${E.E05}/rsvps`, rsvp())), "RSVP_CLOSED");

    await api("PATCH", `/api/events/${E.E01}`, { guestCount: 17 });
    assert.equal(code(await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ partySize: 2 }))), "GUEST_LIMIT_REACHED");
    assert.equal((await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ partySize: 1 }))).status, 201);
  });

  test("simultaneous RSVPs from the same contact never create two replies", async () => {
    const results = await Promise.all([1, 2, 3].map(() => api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ contact: "+8801700000999" }))));
    assert.ok(results.every((r) => [200, 201, 409].includes(r.status)));
    const event = await Event.findById(E.E01);
    assert.equal(event.rsvps.filter((r) => r.contact === "+8801700000999").length, 1);
  });

  test("GET /api/events/:id/food-plan recommends quantities from attendance and flags unmet dietary needs", async () => {
    const res = await api("GET", `/api/events/${E.E01}/food-plan`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.headcount, 148);
    assert.equal(res.body.data.needsUpdate, true);
    const biryani = res.body.data.items.find((i) => i.name === "Mutton kacchi biryani");
    assert.deepEqual([biryani.plannedQuantity, biryani.recommendedQuantity, biryani.change], [60, 59.2, -0.8]);
    assert.deepEqual(res.body.data.unmetDietaryNeeds, ["diabetic"]);

    // After the deadline only yes + maybe count: E05 has 7 yes and 2 maybe.
    const closed = await api("GET", `/api/events/${E.E05}/food-plan`);
    assert.equal(closed.body.data.headcount, 9);
    assert.equal((await api("GET", `/api/events/${MISSING_ID}/food-plan`)).status, 404);
  });

  test("PATCH /api/events/:id/food-plan applies the recommendation once", async () => {
    const res = await api("PATCH", `/api/events/${E.E01}/food-plan`, { note: "Updated after first RSVPs" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.needsUpdate, false);
    assert.equal(res.body.data.lastPlannedFor, 148);
    assert.ok(res.body.changes.some((c) => c.field === "Chicken roast (piece)" && c.from === 150 && c.to === 148));

    assert.equal(code(await api("PATCH", `/api/events/${E.E01}/food-plan`, {})), "FOOD_PLAN_UP_TO_DATE");
    assert.equal(code(await api("PATCH", `/api/events/${E.E03}/food-plan`, {})), "EVENT_LOCKED");
    assert.equal((await api("PATCH", `/api/events/${E.E01}/food-plan`, { headcount: 5 })).status, 400);
    assert.equal((await api("PATCH", `/api/events/${MISSING_ID}/food-plan`, {})).status, 404);

    const empty = await api("POST", "/api/events", newEvent({ menu: [] }));
    assert.equal(code(await api("PATCH", `/api/events/${empty.body.data._id}/food-plan`, {})), "MENU_EMPTY");
  });
});

describe("#15: food plan alerts (notify) and invitation cover upload", () => {
  const host = () => User.findOne({ email: DEMO_HOST.email });
  const alertsFor = async (user) => Notification.find({ user: user._id });

  beforeEach(() => Notification.deleteMany({}));

  test("the host is notified once when an RSVP makes the food plan out of date", async () => {
    // Bring E01's plan up to date first, so the next reply is the one that changes it.
    assert.equal((await api("PATCH", `/api/events/${E.E01}/food-plan`, {})).status, 200);
    const owner = await host();

    const first = await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ response: "no" }), { cookie: null });
    assert.equal(first.status, 201);
    assert.equal(first.body.data.foodPlanNeedsUpdate, true);
    const alerts = await alertsFor(owner);
    assert.equal(alerts.length, 1);
    const { title } = await Event.findById(E.E01);
    assert.ok(alerts[0].message.includes(`"${title}"`), alerts[0].message);
    assert.match(alerts[0].message, /Review the food plan/);

    // Still out of date: no second alert for the next reply.
    await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ contact: "second@example.com", response: "no" }), { cookie: null });
    assert.equal((await alertsFor(owner)).length, 1);

    // After the host updates the plan, the next change alerts again.
    await api("PATCH", `/api/events/${E.E01}/food-plan`, {});
    await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ contact: "third@example.com", response: "no" }), { cookie: null });
    assert.equal((await alertsFor(owner)).length, 2);
  });

  test("no alert while the plan already needs an update, and guests never get one", async () => {
    // The seeded E01 plan is already out of date.
    await api("POST", `/api/events/${E.E01}/rsvps`, rsvp(), { cookie: null });
    assert.equal(await Notification.countDocuments({}), 0);
  });

  describe("POST /api/events/:id/invitation/cover", () => {
    const { v2: cloudinary } = require("cloudinary");
    const realUploader = { ...cloudinary.uploader };
    const KEYS = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];
    const savedEnv = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
    const uploads = [];
    const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(200)]);
    const PDF = Buffer.concat([Buffer.from("%PDF-1.7\n"), Buffer.alloc(200)]);

    beforeEach(() => {
      uploads.length = 0;
      for (const k of KEYS) process.env[k] = "test";
      cloudinary.uploader.upload_stream = (options, callback) => ({
        end() {
          uploads.push(options);
          const publicId = `${options.folder}/c${uploads.length}`;
          setImmediate(() => callback(null, { secure_url: `https://res.cloudinary.com/demo/${publicId}`, public_id: publicId }));
        }
      });
    });

    after(() => {
      Object.assign(cloudinary.uploader, realUploader);
      for (const k of KEYS) {
        if (savedEnv[k] === undefined) delete process.env[k];
        else process.env[k] = savedEnv[k];
      }
    });

    async function sendCover(id, bytes, { cookie = hostCookie, type = "image/png", name = "cover.png" } = {}) {
      const form = new FormData();
      if (bytes) form.append("cover", new Blob([bytes], { type }), name);
      const res = await fetch(`${base}/api/events/${id}/invitation/cover`, {
        method: "POST",
        body: form,
        headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}
      });
      return { status: res.status, body: await res.json() };
    }

    test("stores the picture in Cloudinary and the link can be saved on the invitation", async () => {
      const res = await sendCover(E.E01, PNG);
      assert.equal(res.status, 201);
      assert.match(res.body.data.url, /^https:\/\/res\.cloudinary\.com\/demo\/utshob\/invitations\//);
      assert.equal(uploads[0].folder, `utshob/invitations/${E.E01}`);

      const saved = await api("PUT", `/api/events/${E.E01}/invitation`, {
        template: "classic", message: "Please join us for the celebration.", rsvpDeadline: inDays(5), coverImage: res.body.data.url
      });
      assert.equal(saved.status, 200);
      assert.equal(saved.body.data.invitation.coverImage, res.body.data.url);
    });

    test("only images, only the owner, only editable events", async () => {
      assert.equal(code(await sendCover(E.E01, PDF, { type: "application/pdf", name: "x.pdf" })), "FILE_TYPE_NOT_ALLOWED");
      assert.equal(code(await sendCover(E.E01, null)), "FILE_REQUIRED");
      assert.equal((await sendCover(E.E01, PNG, { cookie: null })).status, 401);
      const other = await registerAs("cover.other.host@example.com");
      assert.equal((await sendCover(E.E01, PNG, { cookie: other })).status, 404);
      assert.equal(code(await sendCover(E.E03, PNG)), "EVENT_LOCKED");
      assert.equal(uploads.length, 0, "nothing reached Cloudinary");
    });

    test("503 when uploads are not set up", async () => {
      for (const k of KEYS) delete process.env[k];
      assert.equal(code(await sendCover(E.E01, PNG)), "UPLOAD_UNAVAILABLE");
    });
  });
});

describe("Feature 2: expenses, cost splitting and contributions", () => {
  const expense = (overrides = {}) => ({
    title: "Sound system rental", category: "entertainment", amount: 10000, paidBy: "mitu rahman", splitType: "equal", ...overrides
  });

  test("splitCents always adds up exactly", () => {
    assert.deepEqual(splitCents(10000, [1, 1, 1]), [3334, 3333, 3333]);
    assert.deepEqual(splitCents(1, [50, 50, 0]), [1, 0, 0]);
    assert.equal(splitCents(9999, [33.3, 33.3, 33.4]).reduce((a, b) => a + b), 9999);
  });

  test("POST /api/events/:id/expenses supports equal, custom and percentage splits", async () => {
    const equal = await api("POST", `/api/events/${E.E01}/expenses`, expense());
    assert.equal(equal.status, 201);
    assert.equal(equal.body.data.paidBy, "Mitu Rahman");
    assert.deepEqual(equal.body.data.shares.map((s) => s.amount), [3333.34, 3333.33, 3333.33]);
    assert.equal(equal.body.budget.spent, 463000);

    const some = await api("POST", `/api/events/${E.E01}/expenses`, expense({ participants: ["Arif Hossain", "Sabbir Ahmed"] }));
    assert.deepEqual(some.body.data.shares.map((s) => s.amount), [5000, 5000]);

    const custom = await api("POST", `/api/events/${E.E01}/expenses`, expense({
      splitType: "custom", shares: [{ member: "Arif Hossain", amount: 7000 }, { member: "Mitu Rahman", amount: 3000 }]
    }));
    assert.equal(custom.status, 201);

    const percent = await api("POST", `/api/events/${E.E01}/expenses`, expense({
      amount: 999.99, splitType: "percentage",
      shares: [{ member: "Arif Hossain", percent: 50 }, { member: "Mitu Rahman", percent: 30 }, { member: "Sabbir Ahmed", percent: 20 }]
    }));
    assert.equal(percent.status, 201);
    const total = percent.body.data.shares.reduce((a, s) => a + Math.round(s.amount * 100), 0);
    assert.equal(total, 99999);
  });

  test("POST /api/events/:id/expenses warns when the budget is exceeded", async () => {
    const res = await api("POST", `/api/events/${E.E05}/expenses`, expense({ amount: 30000, paidBy: "Rakib Hossain" }));
    assert.equal(res.status, 201);
    assert.equal(res.body.budget.overBudget, true);
    assert.match(res.body.message, /over budget by BDT 2000/);
  });

  test("POST /api/events/:id/expenses: 400 bad input and bad splits, 404, 409 cancelled event", async () => {
    const bad = [
      expense({ amount: 0 }),
      expense({ amount: 10.555 }),
      expense({ category: "jewellery" }),
      expense({ splitType: "half" }),
      expense({ paidBy: "Stranger" }),
      expense({ participants: ["Nobody"] }),
      expense({ splitType: "custom" }),
      expense({ splitType: "custom", shares: [{ member: "Arif Hossain", amount: 9000 }] }),
      expense({ splitType: "percentage", shares: [{ member: "Arif Hossain", percent: 60 }, { member: "Mitu Rahman", percent: 30 }] }),
      expense({ splitType: "custom", shares: [{ member: "Arif Hossain", amount: 5000 }, { member: "arif hossain", amount: 5000 }] }),
      expense({ shares: [{ member: "Arif Hossain", amount: 10000 }] })
    ];
    for (const body of bad) {
      assert.equal((await api("POST", `/api/events/${E.E01}/expenses`, body)).status, 400, JSON.stringify(body));
    }
    assert.equal(code(await api("POST", `/api/events/${E.E01}/expenses`, expense({ paidBy: "Stranger" }))), "UNKNOWN_MEMBER");
    assert.equal(code(await api("POST", `/api/events/${E.E01}/expenses`, bad[7])), "SPLIT_MISMATCH");
    assert.equal((await api("POST", `/api/events/${MISSING_ID}/expenses`, expense())).status, 404);
    assert.equal(code(await api("POST", `/api/events/${E.E04}/expenses`, expense({ paidBy: "Tania Akter" }))), "EVENT_CANCELLED");
  });

  test("GET /api/events/:id/expenses lists expenses with a budget summary", async () => {
    const res = await api("GET", `/api/events/${E.E01}/expenses`);
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 4);
    assert.equal(res.body.budget.spent, 453000);
    assert.equal(res.body.budget.remaining, 347000);
    assert.equal(res.body.budget.byCategory.venue, 200000);

    assert.equal((await api("GET", `/api/events/${E.E01}/expenses?category=venue`)).body.count, 1);
    assert.equal((await api("GET", `/api/events/${E.E03}/expenses`)).body.budget.overBudget, true);
    assert.equal((await api("GET", `/api/events/${E.E01}/expenses?category=gold`)).status, 400);
    assert.equal((await api("GET", `/api/events/${MISSING_ID}/expenses`)).status, 404);
  });

  test("GET /api/events/:id/balances shows who owes whom and settles everyone", async () => {
    const res = await api("GET", `/api/events/${E.E01}/balances`);
    assert.equal(res.status, 200);
    const arif = res.body.data.balances.find((b) => b.member === "Arif Hossain");
    assert.deepEqual([arif.paid, arif.share, arif.net, arif.status], [350000, 150666.67, 199333.33, "gets_back"]);
    assert.deepEqual(res.body.data.settlements, [
      { from: "Sabbir Ahmed", to: "Arif Hossain", amount: 133166.66 },
      { from: "Mitu Rahman", to: "Arif Hossain", amount: 66166.67 }
    ]);
    const net = res.body.data.balances.reduce((a, b) => a + Math.round(b.net * 100), 0);
    assert.equal(net, 0, "balances always cancel out");
    assert.equal(res.body.data.contributionsReceived, 38000, "only received money counts, not pledges");

    const empty = await api("GET", `/api/events/${E.E02}/balances`);
    assert.deepEqual(empty.body.data.settlements, []);
    assert.equal((await api("GET", `/api/events/${MISSING_ID}/balances`)).status, 404);
  });

  test("POST /api/events/:id/contributions records cash, sponsorship and in-kind pledges", async () => {
    const cash = await api("POST", `/api/events/${E.E01}/contributions`, { contributorName: "Shahana Parvin", contributorType: "family", kind: "cash", amount: 15000 });
    assert.equal(cash.status, 201);
    assert.equal(cash.body.data.status, "pledged");
    assert.equal(cash.body.data.receivedAmount, null);
    assert.equal(cash.body.data.dedupeKey, undefined);

    const goods = await api("POST", `/api/events/${E.E01}/contributions`, {
      contributorName: "Monir Hossain", contributorType: "friend", kind: "in_kind", itemDescription: "Sound system for the night", estimatedValue: 8000
    });
    assert.equal(goods.status, 201);
    assert.equal(goods.body.data.pledgedAmount, null);
  });

  test("POST /api/events/:id/contributions: 400 bad input, 404, 409 duplicate or cancelled event", async () => {
    const ok = { contributorName: "Shahana Parvin", contributorType: "family", kind: "cash", amount: 15000 };
    const bad = [
      { ...ok, kind: "crypto" },
      { ...ok, amount: -5 },
      { ...ok, amount: undefined },
      { ...ok, kind: "in_kind" },
      { ...ok, itemDescription: "rice" },
      { ...ok, kind: "sponsorship" }
    ];
    for (const body of bad) {
      assert.equal((await api("POST", `/api/events/${E.E01}/contributions`, body)).status, 400, JSON.stringify(body));
    }
    assert.equal((await api("POST", `/api/events/${MISSING_ID}/contributions`, ok)).status, 404);
    assert.equal(code(await api("POST", `/api/events/${E.E04}/contributions`, ok)), "EVENT_CANCELLED");

    // Seeded open pledge: Jamal Hossain, cash, 50000.
    const dup = await api("POST", `/api/events/${E.E01}/contributions`, { contributorName: "jamal hossain", contributorType: "family", kind: "cash", amount: 50000 });
    assert.equal(code(dup), "DUPLICATE_PLEDGE");
  });

  test("simultaneous identical pledges: only one is saved", async () => {
    const body = { contributorName: "Rupa Das", contributorType: "guest", kind: "cash", amount: 2000 };
    const results = await Promise.all([1, 2, 3].map(() => api("POST", `/api/events/${E.E01}/contributions`, body)));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
  });

  test("GET /api/events/:id/contributions keeps pledged and received money separate", async () => {
    const res = await api("GET", `/api/events/${E.E01}/contributions`);
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 5);
    assert.deepEqual(res.body.summary.money, { pledgedNotYetReceived: 50000, received: 38000 });
    assert.deepEqual(res.body.summary.counts, { pledged: 2, received: 2, cancelled: 1 });

    assert.equal((await api("GET", `/api/events/${E.E01}/contributions?status=received`)).body.count, 2);
    assert.equal((await api("GET", `/api/events/${E.E01}/contributions?kind=in_kind`)).body.count, 1);
    assert.equal((await api("GET", `/api/events/${E.E01}/contributions?status=promised`)).status, 400);
    assert.equal((await api("GET", `/api/events/${MISSING_ID}/contributions`)).status, 404);
  });

  test("PATCH contribution: receive a pledge (partial amounts allowed) and keep the pledge amount", async () => {
    const res = await api("PATCH", `/api/events/${E.E01}/contributions/${C.C01}`, { status: "received", receivedAmount: 45000, paymentMethod: "bank_transfer" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.pledgedAmount, 50000);
    assert.equal(res.body.data.receivedAmount, 45000);
    assert.deepEqual(res.body.pledgeCheck, { pledged: 50000, received: 45000, difference: -5000, fullyReceived: false });

    const list = await api("GET", `/api/events/${E.E01}/contributions`);
    assert.deepEqual(list.body.summary.money, { pledgedNotYetReceived: 0, received: 83000 });

    const goods = await api("PATCH", `/api/events/${E.E01}/contributions/${C.C03}`, { status: "received" });
    assert.equal(goods.status, 200);
    assert.equal(goods.body.pledgeCheck, undefined);
  });

  test("PATCH contribution: 400 bad input, 404, 409 for finished contributions", async () => {
    const url = `/api/events/${E.E01}/contributions/${C.C01}`;
    assert.equal((await api("PATCH", url, { status: "received" })).status, 400, "money needs receivedAmount");
    assert.equal((await api("PATCH", url, { status: "received", receivedAmount: 100 })).status, 400, "money needs paymentMethod");
    assert.equal((await api("PATCH", url, { status: "received", receivedAmount: 100, paymentMethod: "cheque" })).status, 400);
    assert.equal((await api("PATCH", url, { status: "cancelled" })).status, 400, "cancel needs a reason");
    assert.equal((await api("PATCH", url, { status: "refunded" })).status, 400);
    assert.equal((await api("PATCH", `/api/events/${E.E01}/contributions/${C.C03}`, { status: "received", receivedAmount: 5 })).status, 400);

    assert.equal(code(await api("PATCH", `/api/events/${E.E01}/contributions/${MISSING_ID}`, { status: "cancelled", reason: "x" })), "CONTRIBUTION_NOT_FOUND");
    assert.equal(code(await api("PATCH", `/api/events/${E.E03}/contributions/${C.C01}`, { status: "cancelled", reason: "x" })), "CONTRIBUTION_NOT_FOUND", "must belong to the event");
    assert.equal(code(await api("PATCH", `/api/events/${E.E01}/contributions/abc`, { status: "cancelled", reason: "x" })), "INVALID_ID");

    assert.equal(code(await api("PATCH", `/api/events/${E.E01}/contributions/${C.C02}`, { status: "received", receivedAmount: 1, paymentMethod: "cash" })), "INVALID_TRANSITION");
    assert.equal(code(await api("PATCH", `/api/events/${E.E01}/contributions/${C.C05}`, { status: "cancelled", reason: "again" })), "INVALID_TRANSITION");
    assert.equal(code(await api("PATCH", url, { status: "pledged" })), "INVALID_TRANSITION");

    const cancelled = await api("PATCH", url, { status: "cancelled", reason: "Uncle changed his mind" });
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.cancellationReason, "Uncle changed his mind");
  });

  test("simultaneous receipts of one pledge: only one succeeds", async () => {
    const url = `/api/events/${E.E01}/contributions/${C.C01}`;
    const body = { status: "received", receivedAmount: 50000, paymentMethod: "cash" };
    const results = await Promise.all([api("PATCH", url, body), api("PATCH", url, body)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  });
});

describe("#9: events belong to the user who created them", () => {
  test("logged-out callers get 401, but guests can still RSVP", async () => {
    for (const [method, path, body] of [
      ["GET", "/api/events"],
      ["POST", "/api/events", newEvent()],
      ["GET", `/api/events/${E.E01}`],
      ["PATCH", `/api/events/${E.E02}`, { budget: 1 }],
      ["DELETE", `/api/events/${E.E02}`],
      ["GET", `/api/events/${E.E01}/expenses`]
    ]) {
      const res = await api(method, path, body, { cookie: null });
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.equal(code(res), "AUTH_REQUIRED");
    }
    const reply = await api("POST", `/api/events/${E.E01}/rsvps`, rsvp({ contact: "anon@example.com" }), { cookie: null });
    assert.equal(reply.status, 201);
  });

  test("only Event Host accounts can use the event routes", async () => {
    const vendor = await registerAs("vendor@example.com", "vendor");
    for (const [method, path, body] of [
      ["POST", "/api/events", newEvent()],
      ["GET", "/api/events"],
      ["GET", `/api/events/${E.E01}`],
      ["DELETE", `/api/events/${E.E02}`]
    ]) {
      const res = await api(method, path, body, { cookie: vendor });
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.equal(code(res), "FORBIDDEN");
    }
  });

  test("a new event is owned by its creator, who cannot set the owner", async () => {
    const res = await api("POST", "/api/events", newEvent());
    assert.equal(res.status, 201);
    const demoHost = await User.findOne({ email: DEMO_HOST.email });
    assert.equal(res.body.data.owner, String(demoHost._id));

    const other = await registerAs("other.host@example.com");
    const sneaky = await api("POST", "/api/events", newEvent({ owner: String(demoHost._id) }), { cookie: other });
    assert.equal(sneaky.status, 400);
  });

  test("host B cannot view, change or delete host A's event, and gets 404 as if it didn't exist", async () => {
    const other = await registerAs("other.host@example.com");
    const as = { cookie: other };
    const snapshot = async () => JSON.stringify(await Event.find().sort({ _id: 1 }).lean());
    const before = await snapshot();
    const counts = async () => [await Expense.countDocuments(), await Contribution.countDocuments()];
    const countsBefore = await counts();
    const attempts = [
      ["GET", `/api/events/${E.E01}`],
      ["PATCH", `/api/events/${E.E02}`, { budget: 1 }],
      ["DELETE", `/api/events/${E.E02}`],
      ["PUT", `/api/events/${E.E02}/invitation`, { template: "modern", message: "Join us for {title}!", rsvpDeadline: inDays(5) }],
      ["PATCH", `/api/events/${E.E02}/status`, { status: "cancelled", reason: "no" }],
      ["GET", `/api/events/${E.E01}/food-plan`],
      ["PATCH", `/api/events/${E.E01}/food-plan`, {}],
      ["GET", `/api/events/${E.E01}/expenses`],
      ["POST", `/api/events/${E.E01}/expenses`, { title: "Snacks", category: "other", amount: 100, paidBy: "Arif Hossain", splitType: "equal" }],
      ["GET", `/api/events/${E.E01}/balances`],
      ["GET", `/api/events/${E.E01}/contributions`],
      ["PATCH", `/api/events/${E.E01}/contributions/${C.C01}`, { status: "received", amountReceived: 1 }]
    ];
    for (const [method, path, body] of attempts) {
      const res = await api(method, path, body, as);
      assert.equal(res.status, 404, `${method} ${path}`);
      assert.equal(code(res), "EVENT_NOT_FOUND");
    }
    assert.equal(await snapshot(), before, "no event was changed or deleted");
    assert.deepEqual(await counts(), countsBefore, "no expense or contribution was added or changed");
    assert.equal((await api("GET", "/api/events", undefined, as)).body.count, 0, "their list is empty");
  });

  test("each user's list shows only their own events", async () => {
    const other = await registerAs("other.host@example.com");
    const theirs = await api("POST", "/api/events", newEvent({ title: "Someone Else's Party" }), { cookie: other });
    const mine = await api("GET", "/api/events");
    assert.equal(mine.body.count, 5);
    assert.ok(!mine.body.data.some((e) => e._id === theirs.body.data._id));
    const list = await api("GET", "/api/events", undefined, { cookie: other });
    assert.deepEqual(list.body.data.map((e) => e._id), [theirs.body.data._id]);
  });

  test("dashboard: when=upcoming is soonest first, when=past is most recent first", async () => {
    const now = Date.now();
    const upcoming = (await api("GET", "/api/events?when=upcoming")).body.data;
    const past = (await api("GET", "/api/events?when=past")).body.data;
    assert.equal(upcoming.length + past.length, 5);
    assert.ok(past.length >= 1 && upcoming.length >= 1);
    const times = (list) => list.map((e) => new Date(e.eventDate).getTime());
    assert.ok(times(upcoming).every((t) => t >= now));
    assert.ok(times(past).every((t) => t < now));
    assert.deepEqual(times(upcoming), [...times(upcoming)].sort((a, b) => a - b));
    assert.deepEqual(times(past), [...times(past)].sort((a, b) => b - a));

    assert.equal((await api("GET", "/api/events?when=soon")).status, 400);
    assert.equal((await api("GET", "/api/events?when=past&upcoming=true")).status, 400);
  });

  test("DELETE on a draft nobody replied to really deletes it, with its expenses and contributions", async () => {
    const draft = (await api("POST", "/api/events", newEvent())).body.data;
    await api("POST", `/api/events/${draft._id}/expenses`, { title: "Deposit", category: "venue", amount: 5000, paidBy: "Tareq Sujat", splitType: "equal" });
    assert.equal(await Expense.countDocuments({ event: draft._id }), 1);

    const res = await api("DELETE", `/api/events/${draft._id}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.deleted, true);
    assert.equal(res.body.data.deletedExpenses, 1);
    assert.equal(await Event.findById(draft._id), null);
    assert.equal(await Expense.countDocuments({ event: draft._id }), 0);
    assert.equal(code(await api("GET", `/api/events/${draft._id}`)), "EVENT_NOT_FOUND");
    assert.equal(code(await api("DELETE", `/api/events/${draft._id}`)), "EVENT_NOT_FOUND");
    assert.equal(code(await api("DELETE", "/api/events/abc")), "INVALID_ID");
  });

  test("DELETE on a published event with RSVPs cancels it instead and keeps the replies", async () => {
    const before = await Event.findById(E.E01);
    assert.ok(before.rsvps.length > 0);
    const res = await api("DELETE", `/api/events/${E.E01}`, { reason: "Venue flooded" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.deleted, false);
    assert.equal(res.body.data.status, "cancelled");
    assert.equal(res.body.data.cancellationReason, "Venue flooded");

    const after = await Event.findById(E.E01);
    assert.equal(after.rsvps.length, before.rsvps.length, "guests' replies are kept");
    assert.ok(await Expense.countDocuments({ event: E.E01 }) > 0, "expenses are kept");
    const entry = after.history.at(-1);
    assert.equal(entry.type, "status_changed");
    assert.deepEqual(JSON.parse(JSON.stringify(entry.changes[0])), { field: "status", from: "published", to: "cancelled" });

    // Without a reason, a default one is recorded.
    const other = await api("DELETE", `/api/events/${E.E05}`);
    assert.equal(other.body.data.cancellationReason, "Deleted by the host.");
  });

  test("DELETE refuses completed and cancelled events, and bad bodies", async () => {
    assert.equal(code(await api("DELETE", `/api/events/${E.E03}`)), "EVENT_LOCKED");
    assert.equal(code(await api("DELETE", `/api/events/${E.E04}`)), "EVENT_LOCKED");
    assert.equal((await api("DELETE", `/api/events/${E.E02}`, { status: "x" })).status, 400);
    assert.ok(await Event.findById(E.E02), "a rejected request deletes nothing");
  });

  test("PATCH with an out-of-date version gets 409 instead of overwriting another tab's change", async () => {
    const opened = (await api("GET", `/api/events/${E.E02}`)).body.data;
    // Tab 1 saves first.
    const first = await api("PATCH", `/api/events/${E.E02}`, { version: opened.__v, budget: 70000 });
    assert.equal(first.status, 200);
    assert.ok(first.body.data.__v > opened.__v);
    // Tab 2 still has the old version.
    const second = await api("PATCH", `/api/events/${E.E02}`, { version: opened.__v, budget: 90000 });
    assert.equal(second.status, 409);
    assert.equal(code(second), "EVENT_CHANGED");
    assert.equal((await Event.findById(E.E02)).budget, 70000, "tab 1's change is kept");
    // With the new version it works; without a version it still works as before.
    assert.equal((await api("PATCH", `/api/events/${E.E02}`, { version: first.body.data.__v, budget: 90000 })).status, 200);
    assert.equal((await api("PATCH", `/api/events/${E.E02}`, { budget: 95000 })).status, 200);
    assert.equal((await api("PATCH", `/api/events/${E.E02}`, { version: "1", budget: 1 })).status, 400);
  });

  test("guest count must be a positive whole number", async () => {
    for (const guestCount of [0, -5, 2.5, "abc", "50", null, 5001]) {
      const res = await api("POST", "/api/events", newEvent({ guestCount }));
      assert.equal(res.status, 400, JSON.stringify(guestCount));
    }
    assert.equal((await api("PATCH", `/api/events/${E.E02}`, { guestCount: -1 })).status, 400);
  });
});

describe("#11: dietary requirements", () => {
  const summaryOf = async (id) => (await api("GET", `/api/events/${id}`)).body.data.dietarySummary;
  const byTag = (summary) => Object.fromEntries(summary.tags.map((t) => [t.tag, t]));

  test("GET /api/dietary-tags lists the shared diets with labels, without logging in", async () => {
    const res = await api("GET", "/api/dietary-tags", undefined, { cookie: null });
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 7);
    assert.deepEqual(res.body.data.map((d) => d.tag), ["vegetarian", "vegan", "halal", "gluten_free", "nut_free", "dairy_free", "diabetic"]);
    assert.deepEqual(res.body.data.find((d) => d.tag === "gluten_free"), { tag: "gluten_free", label: "Gluten-free", allergy: true });
  });

  test("the event shows people per diet from the RSVPs, which dishes suit each, and diets with no dish", async () => {
    const summary = await summaryOf(E.E01);
    assert.deepEqual(summary.tags.map((t) => t.tag), ["vegetarian", "gluten_free", "diabetic"], "only diets someone needs, in list order");
    const tags = byTag(summary);
    assert.deepEqual([tags.vegetarian.attending, tags.vegetarian.maybe], [3, 0]);
    assert.deepEqual([tags.gluten_free.attending, tags.gluten_free.allergy], [2, true]);
    assert.deepEqual([tags.diabetic.attending, tags.diabetic.maybe], [0, 2], "maybe is counted separately");
    assert.deepEqual(tags.vegetarian.servedBy, ["Mixed vegetable curry", "Borhani", "Firni"]);
    assert.equal(tags.diabetic.covered, false);
    assert.deepEqual(summary.uncovered, ["diabetic"]);
    assert.deepEqual(summary.custom, []);
  });

  test("the host picks diets in any spelling and adds custom needs, which stay separate", async () => {
    const res = await api("PATCH", `/api/events/${E.E01}`, {
      dietaryTags: ["HALAL", " vegan ", "Gluten-free", "halal"],
      customDietaryTags: ["No  Shellfish", "no shellfish", "Low salt"]
    });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data.dietaryTags, ["vegan", "halal", "gluten_free"], "keys, no repeats, list order");
    assert.deepEqual(res.body.data.customDietaryTags, ["no shellfish", "low salt"]);

    const tags = byTag(res.body.data.dietarySummary);
    assert.equal(tags.vegan.requiredByHost, true);
    assert.equal(tags.vegan.attending, 0, "chosen by the host even though no guest asked yet");
    assert.equal(tags.vegan.covered, true);
    assert.deepEqual(res.body.data.dietarySummary.custom.map((c) => [c.need, c.requiredByHost]), [["no shellfish", true], ["low salt", true]]);
    const change = res.body.data.history.at(-1).changes.find((c) => c.field === "dietaryTags");
    assert.deepEqual(change.to, ["vegan", "halal", "gluten_free"]);
  });

  test("unknown diets, standard diets typed as custom, and bad custom tags get 400", async () => {
    const bad = [
      { dietaryTags: ["keto"] },
      { dietaryTags: "halal" },
      { customDietaryTags: ["Vegan"] },
      { customDietaryTags: ["gluten free"] },
      { customDietaryTags: ["x"] },
      { customDietaryTags: ["a".repeat(41)] },
      { customDietaryTags: [5] },
      { customDietaryTags: Array.from({ length: 11 }, (_, i) => `need ${i}`) }
    ];
    for (const body of bad) {
      const res = await api("PATCH", `/api/events/${E.E02}`, body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
    const keto = await api("PATCH", `/api/events/${E.E02}`, { dietaryTags: ["Halal", "keto"] });
    assert.match(keto.body.error.message, /"keto".*custom tags/);
    const menu = await api("POST", "/api/events", newEvent({ menu: [{ name: "Dal", portionPerGuest: 0.2, unit: "kg", dietaryTags: ["paleo"] }] }));
    assert.match(menu.body.error.message, /^menu\[0\]: dietaryTags has "paleo"/);
  });

  test("dishes accept diets in any spelling, and a new event reports diets with no dish", async () => {
    const res = await api("POST", "/api/events", newEvent({
      dietaryTags: ["Diabetic", "halal"],
      menu: [{ name: "Beef tehari", portionPerGuest: 0.3, unit: "kg", dietaryTags: ["HALAL", "Nut-Free"] }]
    }));
    assert.equal(res.status, 201);
    assert.deepEqual(res.body.data.menu[0].dietaryTags, ["halal", "nut_free"]);
    assert.deepEqual(res.body.data.dietarySummary.uncovered, ["diabetic"]);
    assert.deepEqual(byTag(res.body.data.dietarySummary).halal.servedBy, ["Beef tehari"]);
  });

  test("guests' diets are counted in people; a changed reply replaces the old one; 'no' doesn't count", async () => {
    const reply = { guestName: "Rumana Akter", contact: "rumana@example.com", response: "yes", partySize: 4, dietaryNeeds: ["Vegan", "nut free"], customDietaryNeeds: ["No onion"] };
    assert.equal((await api("POST", `/api/events/${E.E01}/rsvps`, reply, { cookie: null })).status, 201);
    let summary = await summaryOf(E.E01);
    assert.deepEqual([byTag(summary).vegan.attending, byTag(summary).nut_free.attending], [4, 4]);
    assert.equal(byTag(summary).nut_free.allergy, true);
    assert.ok(summary.uncovered.includes("nut_free"), "no dish is nut-free");
    assert.deepEqual(summary.custom, [{ need: "no onion", requiredByHost: false, attending: 4, maybe: 0 }]);

    await api("POST", `/api/events/${E.E01}/rsvps`, { ...reply, response: "maybe", partySize: 2 }, { cookie: null });
    summary = await summaryOf(E.E01);
    assert.deepEqual([byTag(summary).vegan.attending, byTag(summary).vegan.maybe], [0, 2], "updated, not added again");

    await api("POST", `/api/events/${E.E01}/rsvps`, { ...reply, response: "no" }, { cookie: null });
    summary = await summaryOf(E.E01);
    assert.equal(byTag(summary).vegan, undefined, "'no' replies don't count");
    assert.deepEqual(summary.custom, []);

    const standardAsCustom = await api("POST", `/api/events/${E.E01}/rsvps`, { ...reply, customDietaryNeeds: ["Halal"] }, { cookie: null });
    assert.equal(standardAsCustom.status, 400);
    const tooMany = await api("POST", `/api/events/${E.E01}/rsvps`, { ...reply, customDietaryNeeds: ["a1", "a2", "a3", "a4", "a5", "a6"] }, { cookie: null });
    assert.equal(tooMany.status, 400);
  });
});

describe("event themes", () => {
  test("a new event has no theme until one is chosen; any listed theme can be set, and null resets it", async () => {
    const created = await api("POST", "/api/events", newEvent());
    assert.equal(created.status, 201);
    assert.equal(created.body.data.theme, null, "null: the page uses the theme that suits the type");
    const id = created.body.data._id;

    const withTheme = await api("POST", "/api/events", newEvent({ title: "Holud night", eventType: "wedding", theme: "holud" }));
    assert.equal(withTheme.body.data.theme, "holud");

    const changed = await api("PATCH", `/api/events/${id}`, { theme: "iftar" });
    assert.equal(changed.status, 200);
    assert.equal(changed.body.data.theme, "iftar");
    assert.equal((await Event.findById(id)).theme, "iftar");
    assert.deepEqual((await Event.findById(id)).history.at(-1).changes.map((c) => c.field), ["theme"]);

    const reset = await api("PATCH", `/api/events/${id}`, { theme: null });
    assert.equal(reset.body.data.theme, null);
    const emptyText = await api("PATCH", `/api/events/${id}`, { theme: "iftar" }).then(() => api("PATCH", `/api/events/${id}`, { theme: "" }));
    assert.equal(emptyText.body.data.theme, null);
  });

  test("an unknown theme is a 400, and another host can't change the theme", async () => {
    const bad = await api("PATCH", `/api/events/${E.E02}`, { theme: "neon" });
    assert.equal(bad.status, 400);
    assert.match(bad.body.error.message, /theme must be one of/);
    const notString = await api("POST", "/api/events", newEvent({ theme: 7 }));
    assert.equal(notString.status, 400);

    const other = await registerAs("theme.other@example.com");
    const foreign = await api("PATCH", `/api/events/${E.E02}`, { theme: "eid" }, { cookie: other });
    assert.ok([403, 404].includes(foreign.status), String(foreign.status));
    assert.notEqual((await Event.findById(E.E02)).theme, "eid");
  });
});
