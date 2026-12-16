const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Collector = require("../models/Collector");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const Notification = require("../models/Notification");
const { notify } = require("../utils/notify");
const foodListingRoutes = require("../routes/api/foodListingRoutes");
const pickupCoordinationRoutes = require("../routes/api/pickupCoordinationRoutes");
const cronRoutes = require("../routes/api/cronRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// #87 Telegram updates and reminders. Telegram is mocked; every action must still succeed when
// Telegram is down. The tests play the logged-in user with X-Test-User, like reservation.test.js.

const HOUR = 60 * 60 * 1000;
const MINUTE = 60 * 1000;
const CRON_SECRET = "test-cron-secret";
const NEARBY = { address: "Dhanmondi, Dhaka", lat: 23.7465, lon: 90.376 };
const OTHER_AREA = { address: "Uttara, Dhaka", lat: 23.8759, lon: 90.3795 };

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/food-listings", foodListingRoutes);
  app.use("/api", pickupCoordinationRoutes);
  app.use("/api/cron", cronRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

let mongod;
let server;
let base;
let users;
let collector;
let otherCollector;

const realFetch = global.fetch;
let telegramCalls = [];
let telegramFails = false;

process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
process.env.TELEGRAM_BOT_USERNAME = "utshob_test_bot";
process.env.CRON_SECRET = CRON_SECRET;
process.env.CLIENT_URL = "http://localhost:5173";

// Only api.telegram.org is mocked. The test's own requests use the real fetch.
global.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target.startsWith("https://api.telegram.org/")) {
    telegramCalls.push({ url: target, body: options.body ? JSON.parse(options.body) : null });
    if (telegramFails) {
      return new Response(JSON.stringify({ ok: false, description: "Telegram is down" }), {
        status: 500,
        headers: { "content-type": "application/json" }
      });
    }
    return new Response(JSON.stringify({ ok: true, result: { message_id: telegramCalls.length } }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }
  return realFetch(url, options);
};

async function api(method, path, body, user, headers = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  if (user) requestHeaders["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, {
    method,
    headers: requestHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined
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

const actor = (user) => ({ _id: String(user._id), name: user.name, role: user.role, status: user.status });
const inHours = (hours) => new Date(Date.now() + hours * HOUR);
const inMinutes = (minutes) => new Date(Date.now() + minutes * MINUTE);
const code = (res) => res.body && res.body.error && res.body.error.code;
const messagesFor = async (userId) => (await Notification.find({ user: userId }).sort({ createdAt: 1 }))
  .map((note) => note.message);
const telegramFor = (chatId) => telegramCalls.filter((call) => call.body && call.body.chat_id === chatId);

async function resetTelegram() {
  await User.updateMany({}, { $unset: { telegramChatId: 1 }, $set: { telegramReminders: false } });
  const linked = [
    [users.coordinator, "1001"],
    [users.donor, "1002"],
    [users.collector, "1003"],
    [users.otherCollector, "1004"],
    [users.coordinator2, "1005"]
  ];
  for (const [user, chatId] of linked) {
    await User.updateOne({ _id: user._id }, { $set: { telegramChatId: chatId, telegramReminders: true } });
  }
}

async function makePickup({ pickup: pickupOverrides = {}, listing: listingOverrides = {}, request: requestOverrides = {} } = {}) {
  const now = Date.now();
  const foodListing = await FoodListing.create({
    donor: users.donor._id,
    title: "Chicken biryani",
    quantity: 30,
    remainingQuantity: 10,
    unit: "kg",
    dietaryTags: ["halal"],
    pickupLocation: NEARBY,
    pickupStart: new Date(now + HOUR),
    pickupEnd: new Date(now + 4 * HOUR),
    ...listingOverrides
  });
  const foodRequest = await FoodRequest.create({
    coordinator: users.coordinator._id,
    quantity: 10,
    unit: "kg",
    dietaryNeeds: ["halal"],
    location: OTHER_AREA,
    deadline: new Date(now + 10 * HOUR),
    status: "matched",
    reservedQuantity: 5,
    ...requestOverrides
  });
  const reservation = await Reservation.create({
    listing: foodListing._id,
    request: foodRequest._id,
    coordinator: users.coordinator._id,
    quantity: 5,
    unit: "kg",
    requestQuantity: 5
  });
  const pickup = await Pickup.create({
    reservation: reservation._id,
    coordinator: users.coordinator._id,
    foodName: "Chicken biryani",
    quantity: 5,
    unit: "kg",
    pickupLocation: "Dhanmondi, Dhaka",
    destination: "Mirpur, Dhaka",
    scheduledPickupTime: new Date(now + HOUR),
    pickupWindowStart: new Date(now + HOUR),
    pickupWindowEnd: new Date(now + 4 * HOUR),
    status: "pending",
    ...pickupOverrides
  });
  return { foodListing, foodRequest, reservation, pickup };
}

async function assignedPickup(overrides = {}) {
  const made = await makePickup({
    pickup: { status: "assigned", collector: collector._id, ...overrides }
  });
  return made;
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_telegram_updates_test" });
  await Promise.all([User.syncIndexes(), Collector.syncIndexes(), Notification.syncIndexes()]);

  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = "not-used-in-these-tests";
  const created = await User.create([
    {
      name: "Hope Coordinator", email: "hope@test.org", passwordHash, role: "coordinator",
      coordinatorType: "orphanage", status: "active"
    },
    { name: "Dana Donor", email: "dana@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Karim Collector", email: "karim@test.org", passwordHash, role: "collector", status: "active" },
    { name: "Rafiq Collector", email: "rafiq@test.org", passwordHash, role: "collector", status: "active" },
    {
      name: "Other Coordinator", email: "other@test.org", passwordHash, role: "coordinator",
      coordinatorType: "outreach", status: "active"
    },
    { name: "Unlinked Donor", email: "unlinked@test.org", passwordHash, role: "donor", status: "active" }
  ]);
  users = {
    coordinator: created[0],
    donor: created[1],
    collector: created[2],
    otherCollector: created[3],
    coordinator2: created[4],
    unlinked: created[5]
  };

  collector = await Collector.create({
    name: users.collector.name,
    phone: "01700000001",
    email: users.collector.email,
    user: users.collector._id,
    coordinator: users.coordinator._id
  });
  otherCollector = await Collector.create({
    name: users.otherCollector.name,
    phone: "01700000002",
    email: users.otherCollector.email,
    user: users.otherCollector._id,
    coordinator: users.coordinator._id
  });
});

after(async () => {
  global.fetch = realFetch;
  if (server) {
    server.close();
    await once(server, "close");
  }
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([
    Notification.deleteMany({}),
    Pickup.deleteMany({}),
    Reservation.deleteMany({}),
    FoodRequest.deleteMany({}),
    FoodListing.deleteMany({}),
    Delivery.deleteMany({})
  ]);
  telegramCalls = [];
  telegramFails = false;
  await resetTelegram();
});

describe("#87 notify() sends to Telegram", () => {
  test("linked and on: the bell notification records sent and Telegram gets the text", async () => {
    const note = await notify(users.coordinator._id, "A pickup is waiting for you.");

    assert.equal(note.message, "A pickup is waiting for you.");
    const saved = await Notification.findById(note._id);
    assert.equal(saved.telegram.status, "sent");
    assert.ok(saved.telegram.at instanceof Date);
    assert.equal(saved.telegram.error, undefined);

    assert.equal(telegramCalls.length, 1);
    assert.equal(telegramCalls[0].body.chat_id, "1001");
    assert.equal(telegramCalls[0].body.text, "A pickup is waiting for you.");
  });

  test("not linked or reminders off: skipped, and no Telegram call is made", async () => {
    let note = await notify(users.unlinked._id, "No chat here.");
    assert.equal((await Notification.findById(note._id)).telegram.status, "skipped");

    await User.updateOne({ _id: users.coordinator._id }, { $set: { telegramReminders: false } });
    note = await notify(users.coordinator._id, "Reminders are off.");
    assert.equal((await Notification.findById(note._id)).telegram.status, "skipped");
    assert.equal(telegramCalls.length, 0);
  });

  test("Telegram down: failed is recorded, notify() still resolves and the bell stays", async () => {
    telegramFails = true;
    const note = await notify(users.donor._id, "Your food was reserved.");

    const saved = await Notification.findById(note._id);
    assert.equal(saved.telegram.status, "failed");
    assert.match(saved.telegram.error, /Telegram is down/);
    assert.equal(saved.read, false);
  });
});

describe("#87 pickup messages", () => {
  test("assigning sends the collector and the donor a message; reassigning also tells the old collector", async () => {
    const { pickup } = await makePickup();

    const assigned = await api("PATCH", `/api/pickups/${pickup._id}/assignment`, {
      collectorId: String(collector._id)
    }, actor(users.coordinator));
    assert.equal(assigned.status, 200, JSON.stringify(assigned.body));

    let collectorNotes = await messagesFor(users.collector._id);
    assert.equal(collectorNotes.length, 1);
    assert.match(collectorNotes[0], /assigned to pick up 5 kg of "Chicken biryani"/);
    assert.match(collectorNotes[0], /Dhanmondi, Dhaka/);

    let donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 1);
    assert.match(donorNotes[0], /Karim Collector will pick up your "Chicken biryani"/);
    assert.equal((await messagesFor(users.coordinator._id)).length, 0);
    assert.equal(telegramFor("1003").length, 1);
    assert.equal(telegramFor("1002").length, 1);

    await Notification.deleteMany({});
    telegramCalls = [];
    const reassigned = await api("PATCH", `/api/pickups/${pickup._id}/assignment`, {
      collectorId: String(otherCollector._id),
      expectedCollectorId: String(collector._id)
    }, actor(users.coordinator));
    assert.equal(reassigned.status, 200, JSON.stringify(reassigned.body));

    collectorNotes = await messagesFor(users.collector._id);
    assert.equal(collectorNotes.length, 1);
    assert.match(collectorNotes[0], /removed from the pickup/);
    const newCollectorNotes = await messagesFor(users.otherCollector._id);
    assert.equal(newCollectorNotes.length, 1);
    assert.match(newCollectorNotes[0], /now assigned/);
    donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 1);
    assert.match(donorNotes[0], /Rafiq Collector is now the collector/);
    assert.equal(telegramFor("1003").length, 1);
    assert.equal(telegramFor("1004").length, 1);
  });

  test("a status change goes to the coordinator and donor, not to the collector who pressed the button", async () => {
    const { pickup } = await assignedPickup();

    const res = await api("PATCH", `/api/pickups/${pickup._id}/status`, {
      status: "collected"
    }, actor(users.collector));
    assert.equal(res.status, 200, JSON.stringify(res.body));

    assert.equal((await messagesFor(users.collector._id)).length, 0);
    const coordinatorNotes = await messagesFor(users.coordinator._id);
    assert.equal(coordinatorNotes.length, 1);
    assert.match(coordinatorNotes[0], /Karim Collector changed "Chicken biryani" to collected/);
    const donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 1);
    assert.match(donorNotes[0], /updated the pickup for your "Chicken biryani": collected/);
    assert.equal(telegramFor("1001").length, 1);
    assert.equal(telegramFor("1002").length, 1);
  });

  test("a delay sends the reason and revised ETA to the coordinator and donor", async () => {
    const { pickup } = await assignedPickup();
    const revised = inMinutes(90);

    const res = await api("POST", `/api/pickups/${pickup._id}/delay`, {
      reason: "Heavy traffic",
      revisedArrivalTime: revised.toISOString()
    }, actor(users.collector));
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const coordinatorNotes = await messagesFor(users.coordinator._id);
    assert.equal(coordinatorNotes.length, 1);
    assert.match(coordinatorNotes[0], /reported a delay for "Chicken biryani": Heavy traffic/);
    const donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 1);
    assert.match(donorNotes[0], /New ETA:/);
    assert.equal((await messagesFor(users.collector._id)).length, 0);
  });

  test("cancelling tells the collector and the donor exactly once", async () => {
    const { pickup } = await assignedPickup();

    const res = await api("POST", `/api/pickups/${pickup._id}/cancel`, {
      reason: "The donor's kitchen closed"
    }, actor(users.coordinator));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.foodReturned, true);

    const collectorNotes = await messagesFor(users.collector._id);
    assert.equal(collectorNotes.length, 1);
    assert.match(collectorNotes[0], /was cancelled/);
    assert.match(collectorNotes[0], /kitchen closed/);
    const donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 1);
    assert.match(donorNotes[0], /The food is back on your post/);
    assert.equal((await messagesFor(users.coordinator._id)).length, 0);
  });

  test("a pickup action still succeeds when Telegram is down", async () => {
    const { pickup } = await makePickup();
    telegramFails = true;

    const res = await api("PATCH", `/api/pickups/${pickup._id}/assignment`, {
      collectorId: String(collector._id)
    }, actor(users.coordinator));
    assert.equal(res.status, 200, JSON.stringify(res.body));

    const saved = await Pickup.findById(pickup._id);
    assert.equal(saved.status, "assigned");
    assert.equal(String(saved.collector), String(collector._id));
    const collectorNotes = await Notification.find({ user: users.collector._id });
    assert.equal(collectorNotes.length, 1);
    assert.equal(collectorNotes[0].telegram.status, "failed");
  });
});

describe("#87 collector reports a problem", () => {
  test("only the assigned collector can report; the note is required; the status does not change", async () => {
    const { pickup } = await assignedPickup();
    const path = `/api/pickups/${pickup._id}/problem`;

    assert.equal((await api("POST", path, { type: "unsafe_food", note: "Smells bad" }, actor(users.otherCollector))).status, 404);
    assert.equal((await api("POST", path, { type: "unsafe_food", note: "Smells bad" }, actor(users.coordinator))).status, 403);
    assert.equal(code(await api("POST", path, { type: "unsafe_food" }, actor(users.collector))), "VALIDATION_ERROR");
    assert.equal(code(await api("POST", path, { type: "not_a_problem", note: "x" }, actor(users.collector))), "VALIDATION_ERROR");

    const res = await api("POST", path, {
      type: "unsafe_food",
      note: "The biryani smells bad."
    }, actor(users.collector));
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.pickup.status, "assigned");

    const saved = await Pickup.findById(pickup._id);
    assert.equal(saved.status, "assigned");
    const problem = saved.activity[saved.activity.length - 1];
    assert.equal(problem.type, "problem_reported");
    assert.equal(problem.problemType, "unsafe_food");
    assert.equal(problem.note, "The biryani smells bad.");
    assert.equal(String(problem.actor), String(users.collector._id));

    const coordinatorNotes = await messagesFor(users.coordinator._id);
    assert.equal(coordinatorNotes.length, 1);
    assert.match(coordinatorNotes[0], /Karim Collector reported "food looks unsafe"/);
    assert.match(coordinatorNotes[0], /http:\/\/localhost:5173\/pickups\//);
    // Unsafe food is not one of the two donor problems.
    assert.equal((await messagesFor(users.donor._id)).length, 0);
  });

  test("the donor hears about a donor problem and about less food, but not about the rest", async () => {
    const { pickup } = await assignedPickup();
    const path = `/api/pickups/${pickup._id}/problem`;

    await api("POST", path, { type: "vehicle_issue", note: "Flat tyre" }, actor(users.collector));
    assert.equal((await messagesFor(users.donor._id)).length, 0);

    await api("POST", path, { type: "donor_unavailable", note: "Nobody at the gate" }, actor(users.collector));
    let donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 1);
    assert.match(donorNotes[0], /donor not available/);

    await api("POST", path, { type: "less_food", note: "Only half the trays" }, actor(users.collector));
    donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 2);
    assert.match(donorNotes[1], /less food than expected/);
  });

  test("a finished pickup refuses a problem report", async () => {
    const { pickup } = await assignedPickup();

    const res = await api("POST", `/api/pickups/${pickup._id}/problem`, {
      type: "other",
      note: "Late note"
    }, actor(users.collector));
    assert.equal(res.status, 200);

    await Pickup.updateOne({ _id: pickup._id }, { $set: { status: "delivered", active: false } });
    const refused = await api("POST", `/api/pickups/${pickup._id}/problem`, {
      type: "other",
      note: "After delivery"
    }, actor(users.collector));
    assert.equal(refused.status, 409);
    assert.equal(code(refused), "PICKUP_NOT_ACTIVE");
  });
});

describe("#87 pickup reminder cron", () => {
  async function makeReminderPickups() {
    const windowStart = await makePickup({
      pickup: {
        foodName: "Window food",
        status: "assigned",
        collector: collector._id,
        pickupWindowStart: inMinutes(10),
        pickupWindowEnd: inHours(2),
        scheduledPickupTime: inMinutes(10)
      }
    });
    const notCollected = await makePickup({
      pickup: {
        foodName: "Not collected food",
        status: "assigned",
        collector: collector._id,
        pickupWindowStart: inHours(-1),
        pickupWindowEnd: inMinutes(30),
        scheduledPickupTime: inHours(-1)
      }
    });
    const unassigned = await makePickup({
      pickup: {
        foodName: "Unassigned food",
        status: "pending",
        pickupWindowStart: inMinutes(30),
        pickupWindowEnd: inHours(2),
        scheduledPickupTime: inMinutes(30)
      }
    });
    const late = await makePickup({
      pickup: {
        foodName: "Late food",
        status: "assigned",
        collector: collector._id,
        pickupWindowStart: inHours(-2),
        pickupWindowEnd: inMinutes(-30),
        scheduledPickupTime: inHours(-2)
      }
    });
    return { windowStart, notCollected, unassigned, late };
  }

  test("the endpoint needs the cron secret", async () => {
    assert.equal((await api("GET", "/api/cron/pickup-reminders")).status, 401);
    assert.equal((await api("GET", "/api/cron/pickup-reminders", undefined, undefined, {
      Authorization: "Bearer wrong-secret"
    })).status, 401);
  });

  test("each reminder kind fires once with the right receivers, and a second run sends nothing", async () => {
    const made = await makeReminderPickups();
    const auth = { Authorization: `Bearer ${CRON_SECRET}` };

    const first = await api("GET", "/api/cron/pickup-reminders", undefined, undefined, auth);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(first.body.data.sent, {
      collector_window: 1,
      not_collected: 1,
      unassigned: 1,
      late: 1
    });

    const windowNotes = await messagesFor(users.collector._id);
    assert.ok(windowNotes.some((message) => /Window food.*15 minutes/.test(message)));
    assert.ok(windowNotes.some((message) => /Not collected food.*has not been collected/.test(message)));
    assert.equal(windowNotes.filter((message) => /Unassigned food|Late food/.test(message)).length, 0);

    const coordinatorNotes = await messagesFor(users.coordinator._id);
    assert.ok(coordinatorNotes.some((message) => /Not collected food/.test(message)));
    assert.ok(coordinatorNotes.some((message) => /Unassigned food.*no collector/.test(message)));
    assert.ok(coordinatorNotes.some((message) => /Late food.*is late/.test(message)));

    const donorNotes = await messagesFor(users.donor._id);
    assert.equal(donorNotes.length, 1);
    assert.match(donorNotes[0], /Late food.*is late/);

    for (const { pickup } of Object.values(made)) {
      const saved = await Pickup.findById(pickup._id);
      assert.equal(new Set(saved.remindersSent).size, saved.remindersSent.length);
    }
    assert.deepEqual((await Pickup.findById(made.windowStart.pickup._id)).remindersSent, ["collector_window"]);
    assert.deepEqual((await Pickup.findById(made.notCollected.pickup._id)).remindersSent, ["not_collected"]);
    assert.deepEqual((await Pickup.findById(made.unassigned.pickup._id)).remindersSent, ["unassigned"]);
    assert.deepEqual((await Pickup.findById(made.late.pickup._id)).remindersSent, ["late"]);

    const notificationCount = await Notification.countDocuments({});
    const telegramCount = telegramCalls.length;

    const second = await api("GET", "/api/cron/pickup-reminders", undefined, undefined, auth);
    assert.equal(second.status, 200, JSON.stringify(second.body));
    assert.deepEqual(second.body.data.sent, {
      collector_window: 0,
      not_collected: 0,
      unassigned: 0,
      late: 0
    });
    assert.equal(await Notification.countDocuments({}), notificationCount);
    assert.equal(telegramCalls.length, telegramCount);
  });

  test("an already collected pickup is not reminded or marked late", async () => {
    const done = await makePickup({
      pickup: {
        foodName: "Collected food",
        status: "collected",
        collector: collector._id,
        pickupWindowStart: inHours(-2),
        pickupWindowEnd: inHours(-1),
        scheduledPickupTime: inHours(-2)
      }
    });

    const res = await api("GET", "/api/cron/pickup-reminders", undefined, undefined, {
      Authorization: `Bearer ${CRON_SECRET}`
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.sent.late, 0);
    assert.deepEqual((await Pickup.findById(done.pickup._id)).remindersSent, []);
  });
});

describe("#87 match alerts", () => {
  test("posting food tells each matching coordinator once and nobody else", async () => {
    await FoodRequest.create({
      coordinator: users.coordinator2._id,
      quantity: 4,
      unit: "kg",
      dietaryNeeds: ["halal"],
      location: { address: "Uttara, Dhaka", lat: 23.8759, lon: 90.3795 },
      deadline: inHours(8),
      status: "pending"
    });
    await FoodRequest.create({
      coordinator: users.coordinator2._id,
      quantity: 3,
      unit: "kg",
      dietaryNeeds: ["halal"],
      location: { address: "Uttara, Dhaka", lat: 23.8759, lon: 90.3795 },
      deadline: inHours(9),
      status: "pending"
    });
    // The first coordinator needs vegetarian food, so this halal post does not match.
    await FoodRequest.create({
      coordinator: users.coordinator._id,
      quantity: 4,
      unit: "kg",
      dietaryNeeds: ["vegetarian"],
      location: OTHER_AREA,
      deadline: inHours(8),
      status: "pending"
    });

    const res = await api("POST", "/api/food-listings", {
      title: "Fresh biryani",
      quantity: 12,
      unit: "kg",
      dietaryTags: ["halal"],
      pickupLocation: NEARBY,
      pickupStart: inMinutes(30).toISOString(),
      pickupEnd: inHours(4).toISOString()
    }, actor(users.donor));

    assert.equal(res.status, 201, JSON.stringify(res.body));
    const notes = await messagesFor(users.coordinator2._id);
    assert.equal(notes.length, 1);
    assert.match(notes[0], /New food matches 2 of your food requests/);
    assert.match(notes[0], /Fresh biryani/);
    assert.equal(telegramFor("1005").length, 1);
    assert.equal((await messagesFor(users.coordinator._id)).length, 0);
  });

  test("a post matching nothing sends no alerts", async () => {
    const res = await api("POST", "/api/food-listings", {
      title: "Plain rice",
      quantity: 5,
      unit: "kg",
      dietaryTags: [],
      pickupLocation: NEARBY,
      pickupStart: inMinutes(30).toISOString(),
      pickupEnd: inHours(4).toISOString()
    }, actor(users.donor));

    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(await Notification.countDocuments({}), 0);
    assert.equal(telegramCalls.length, 0);
  });
});
