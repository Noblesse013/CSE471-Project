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
const Notification = require("../models/Notification");
const TelegramLinkCode = require("../models/TelegramLinkCode");
const telegramRoutes = require("../routes/api/telegramRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const { matchPlainWords } = require("../utils/telegramCommands");

// #86 Role-based bot commands. Every command only reads, and each role sees only its own data,
// scoped like the app. Telegram is mocked; the settings routes play the user with X-Test-User.

const HOUR = 60 * 60 * 1000;
const SECRET = "test-webhook-secret";
const NEARBY = { address: "Dhanmondi, Dhaka", lat: 23.7465, lon: 90.376 };
const OTHER_AREA = { address: "Uttara, Dhaka", lat: 23.8759, lon: 90.3795 };
const CHATS = { coordinator: 1001, collector: 1002, donor: 1003, host: 1004, otherCoordinator: 1005 };

process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
process.env.TELEGRAM_BOT_USERNAME = "utshob_test_bot";
process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/telegram", telegramRoutes);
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

global.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target.startsWith("https://api.telegram.org/")) {
    telegramCalls.push({ method: target.split("/").pop(), body: options.body ? JSON.parse(options.body) : null });
    return new Response(JSON.stringify({ ok: true, result: true }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }
  return realFetch(url, options);
};

async function api(method, path, body, { user, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  if (user) requestHeaders["X-Test-User"] = JSON.stringify({ _id: String(user._id), role: user.role, name: user.name });
  const res = await fetch(base + path, {
    method,
    headers: requestHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

// Sends one message to the bot and returns the bot's text reply.
async function say(chatId, text) {
  const before = telegramCalls.length;
  const res = await api("POST", "/api/telegram/webhook", {
    update_id: 1,
    message: { message_id: 1, chat: { id: chatId, type: "private" }, text }
  }, { headers: { "X-Telegram-Bot-Api-Secret-Token": SECRET } });
  assert.equal(res.status, 200);
  const sent = telegramCalls.slice(before).filter((call) => call.method === "sendMessage");
  assert.equal(sent.length, 1, `exactly one reply to "${text}"`);
  return sent[0].body.text;
}

const menuCalls = () => telegramCalls.filter((call) => call.method === "setMyCommands");

async function makePickup({ coordinator = users.coordinator, donor = users.donor, foodName = "Chicken biryani", ...overrides } = {}) {
  const now = Date.now();
  const listing = await FoodListing.create({
    donor: donor._id,
    title: foodName,
    quantity: 30,
    remainingQuantity: 10,
    unit: "kg",
    dietaryTags: ["halal"],
    pickupLocation: NEARBY,
    pickupStart: new Date(now + HOUR),
    pickupEnd: new Date(now + 4 * HOUR)
  });
  const request = await FoodRequest.create({
    coordinator: coordinator._id,
    quantity: 10,
    unit: "kg",
    dietaryNeeds: ["halal"],
    location: OTHER_AREA,
    deadline: new Date(now + 10 * HOUR),
    status: "matched",
    reservedQuantity: 5
  });
  const reservation = await Reservation.create({
    listing: listing._id,
    request: request._id,
    coordinator: coordinator._id,
    quantity: 5,
    unit: "kg",
    requestQuantity: 5
  });
  return Pickup.create({
    reservation: reservation._id,
    coordinator: coordinator._id,
    foodName,
    quantity: 5,
    unit: "kg",
    pickupLocation: "Dhanmondi, Dhaka",
    destination: "Mirpur, Dhaka",
    scheduledPickupTime: new Date(now + HOUR),
    pickupWindowStart: new Date(now + HOUR),
    pickupWindowEnd: new Date(now + 4 * HOUR),
    status: "pending",
    ...overrides
  });
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_telegram_commands_test" });
  await Promise.all([User.syncIndexes(), Collector.syncIndexes(), Notification.syncIndexes(), TelegramLinkCode.syncIndexes()]);

  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = "not-used-in-these-tests";
  const created = await User.create([
    { name: "Hope Coordinator", email: "hope@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Karim Collector", email: "karim@test.org", passwordHash, role: "collector", status: "active" },
    { name: "Dana Donor", email: "dana@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Hasan Host", email: "hasan@test.org", passwordHash, role: "host", status: "active" },
    { name: "Other Coordinator", email: "other@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Rafiq Collector", email: "rafiq@test.org", passwordHash, role: "collector", status: "active" }
  ]);
  users = {
    coordinator: created[0],
    collector: created[1],
    donor: created[2],
    host: created[3],
    otherCoordinator: created[4],
    otherCollectorUser: created[5]
  };
  collector = await Collector.create({
    name: "Karim Collector", phone: "01700000001", user: users.collector._id, coordinator: users.coordinator._id
  });
  otherCollector = await Collector.create({
    name: "Rafiq Collector", phone: "01700000002", user: users.otherCollectorUser._id,
    coordinator: users.otherCoordinator._id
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
    Pickup.deleteMany({}),
    Reservation.deleteMany({}),
    FoodListing.deleteMany({}),
    FoodRequest.deleteMany({}),
    Notification.deleteMany({}),
    TelegramLinkCode.deleteMany({})
  ]);
  await User.updateMany({}, { $unset: { telegramChatId: 1 }, $set: { telegramReminders: false, isActive: true } });
  for (const [key, chatId] of Object.entries(CHATS)) {
    await User.updateOne(
      { _id: users[key]._id },
      { $set: { telegramChatId: String(chatId), telegramReminders: key !== "host" } }
    );
  }
  await Collector.updateOne({ _id: collector._id }, { $set: { isActive: true, availability: "available" } });
  telegramCalls = [];
});

describe("Telegram role commands (#86)", () => {
  test("/updates shows the newest 5 notifications, only the user's own", async () => {
    assert.match(await say(CHATS.donor, "/updates"), /No updates yet/);

    const start = Date.now() - 10 * HOUR;
    for (let i = 1; i <= 7; i += 1) {
      await Notification.create({ user: users.donor._id, message: `Donor update ${i}`, createdAt: new Date(start + i * HOUR) });
    }
    await Notification.create({ user: users.coordinator._id, message: "Not for the donor" });

    const reply = await say(CHATS.donor, "/updates");
    for (let i = 3; i <= 7; i += 1) assert.ok(reply.includes(`Donor update ${i}`), `shows update ${i}`);
    assert.ok(!reply.includes("Donor update 2"), "only the last 5");
    assert.ok(!reply.includes("Not for the donor"), "never another user's updates");
    assert.ok(reply.indexOf("Donor update 7") < reply.indexOf("Donor update 3"), "newest first");
    assert.equal(await Notification.countDocuments({ read: true }), 0, "reading in Telegram doesn't mark them read");
  });

  test("/resume turns reminders back on, and hosts are told about the plan", async () => {
    await say(CHATS.collector, "/stop");
    assert.equal((await User.findById(users.collector._id)).telegramReminders, false);
    assert.match(await say(CHATS.collector, "/resume"), /Reminders are on again/);
    assert.equal((await User.findById(users.collector._id)).telegramReminders, true);
    assert.match(await say(CHATS.collector, "/resume"), /already on/);

    assert.match(await say(CHATS.host, "/resume"), /paid plan/);
    assert.equal((await User.findById(users.host._id)).telegramReminders, false);
  });

  test("collector /today and /next show only their own pickups", async () => {
    assert.match(await say(CHATS.collector, "/today"), /No pickups for you today/);
    assert.match(await say(CHATS.collector, "/next"), /Nothing on your list/);

    // Scheduled now, so it is "today" in Dhaka whatever time the test runs.
    await makePickup({
      foodName: "Vegetable khichuri", status: "assigned", collector: collector._id,
      instructions: "Ring the bell twice", scheduledPickupTime: new Date()
    });
    await makePickup({ foodName: "Not Karim's rice", status: "assigned", collector: otherCollector._id });
    await makePickup({ foodName: "Delivered dal", status: "delivered", collector: collector._id, active: false });

    const today = await say(CHATS.collector, "/today");
    assert.match(today, /Vegetable khichuri \(5 kg\) - assigned/);
    assert.match(today, /Dhanmondi, Dhaka → Mirpur, Dhaka/);
    assert.ok(!today.includes("Not Karim's rice"), "another collector's pickup is hidden");

    const next = await say(CHATS.collector, "/next");
    assert.match(next, /Vegetable khichuri/);
    assert.match(next, /Ring the bell twice/);
    assert.ok(!next.includes("Delivered dal"), "a finished pickup is not next");
  });

  test("an inactive collector profile gets no pickup list", async () => {
    await makePickup({ status: "assigned", collector: collector._id });
    await Collector.updateOne({ _id: collector._id }, { $set: { isActive: false } });
    assert.match(await say(CHATS.collector, "/today"), /couldn't find an active collector profile/);
  });

  test("coordinator /pickups, /late and /collectors show only their own", async () => {
    await makePickup({ foodName: "Open pending", status: "pending" });
    await makePickup({ foodName: "On the road", status: "in_transit", collector: collector._id });
    await makePickup({
      foodName: "Missed window",
      status: "assigned",
      collector: collector._id,
      scheduledPickupTime: new Date(Date.now() - 3 * HOUR),
      pickupWindowStart: new Date(Date.now() - 3 * HOUR),
      pickupWindowEnd: new Date(Date.now() - HOUR)
    });
    await makePickup({ foodName: "Already delivered", status: "delivered", collector: collector._id, active: false });
    await makePickup({ foodName: "Other coordinator's", coordinator: users.otherCoordinator, status: "pending" });

    const open = await say(CHATS.coordinator, "/pickups");
    assert.match(open, /Open pickups \(3\)/);
    assert.match(open, /Open pending.*\n.*\n.*\n {2}🚴 No collector yet/);
    assert.match(open, /On the road \(5 kg\) - in transit/);
    assert.match(open, /Missed window.*⏰ late/);
    assert.ok(!open.includes("Already delivered"));
    assert.ok(!open.includes("Other coordinator's"));

    const late = await say(CHATS.coordinator, "/late");
    assert.match(late, /Late pickups \(1\)/);
    assert.match(late, /Missed window/);
    assert.match(late, /Karim Collector/);
    assert.ok(!late.includes("On the road"));

    const team = await say(CHATS.coordinator, "/collectors");
    assert.match(team, /Karim Collector - 🟢 available, 2 active pickups/);
    assert.match(team, /01700000001/);
    assert.ok(!team.includes("Rafiq"), "another coordinator's collector is hidden");

    assert.match(await say(CHATS.otherCoordinator, "/late"), /Nothing is late/);
  });

  test("donor /mypickups shows pickups of their own food", async () => {
    assert.match(await say(CHATS.donor, "/mypickups"), /No pickups of your food/);
    await makePickup({ foodName: "Dana's biryani", status: "assigned", collector: collector._id });
    await makePickup({ foodName: "Someone else's food", donor: users.host });

    const reply = await say(CHATS.donor, "/mypickups");
    assert.match(reply, /Dana's biryani \(5 kg\) - assigned/);
    assert.match(reply, /Karim Collector/);
    assert.ok(!reply.includes("Someone else's food"));
  });

  test("a command for another role is refused kindly and shows nothing", async () => {
    await makePickup({ foodName: "Secret pickup", status: "pending" });
    const reply = await say(CHATS.donor, "/pickups");
    assert.match(reply, /That one's for coordinators/);
    assert.ok(!reply.includes("Secret pickup"));
    assert.match(await say(CHATS.coordinator, "/today"), /That one's for collectors/);
    assert.match(await say(CHATS.host, "/mypickups"), /That one's for donors/);
  });

  test("role commands need a linked, active account", async () => {
    assert.match(await say(9999, "/updates"), /not linked to Utshob/);
    assert.match(await say(9999, "/pickups"), /not linked to Utshob/);
    await User.updateOne({ _id: users.coordinator._id }, { $set: { isActive: false } });
    assert.match(await say(CHATS.coordinator, "/pickups"), /isn't active/);
  });

  test("/help lists the role's commands and sets this chat's menu", async () => {
    const help = await say(CHATS.coordinator, "/help");
    for (const command of ["/pickups", "/late", "/collectors", "/updates", "/resume", "/status", "/stop"]) {
      assert.ok(help.includes(command), `coordinator help lists ${command}`);
    }
    assert.ok(!help.includes("/today"), "no collector commands for a coordinator");

    const [menu] = menuCalls();
    assert.deepEqual(menu.body.scope, { type: "chat", chat_id: CHATS.coordinator });
    const names = menu.body.commands.map((c) => c.command);
    assert.deepEqual(names, ["pickups", "late", "collectors", "updates", "status", "stop", "resume", "help"]);

    telegramCalls = [];
    const donorHelp = await say(CHATS.donor, "/help");
    assert.ok(donorHelp.includes("/mypickups"));
    assert.ok(!donorHelp.includes("/late"));
    assert.deepEqual(menuCalls()[0].body.commands.map((c) => c.command)[0], "mypickups");
  });

  test("linking sets the role menu, and unlinking clears it", async () => {
    await User.updateOne({ _id: users.collector._id }, { $unset: { telegramChatId: 1 } });
    const code = await api("POST", "/api/telegram/link-code", undefined, { user: users.collector });
    assert.equal(code.status, 201);
    const welcome = await say(4242, `/start ${code.body.data.code}`);
    assert.match(welcome, /Telegram linked/);
    const menu = menuCalls().at(-1);
    assert.deepEqual(menu.body.scope, { type: "chat", chat_id: 4242 });
    assert.deepEqual(menu.body.commands.slice(0, 2).map((c) => c.command), ["today", "next"]);

    const res = await api("POST", "/api/telegram/unlink", undefined, { user: users.collector });
    assert.equal(res.status, 200);
    const cleared = telegramCalls.filter((call) => call.method === "deleteMyCommands");
    assert.equal(cleared.length, 1);
    assert.deepEqual(cleared[0].body.scope, { type: "chat", chat_id: "4242" });
  });

  test("plain words find the right command for the role", async () => {
    await Notification.create({ user: users.donor._id, message: "Your food was collected" });
    assert.match(await say(CHATS.donor, "what is my update"), /Your food was collected/);
    assert.match(await say(CHATS.donor, "show my pickups"), /No pickups of your food/);
    assert.match(await say(CHATS.coordinator, "Anything late?"), /Nothing is late/);
    assert.match(await say(CHATS.collector, "what's my next pickup"), /Nothing on your list/);
    assert.match(await say(CHATS.collector, "hi"), /Here's what I can do/);
    assert.match(await say(CHATS.collector, "banana"), /didn't catch that/);
    assert.match(await say(9999, "hello"), /Here's what I can do/);
    assert.match(await say(9999, "my updates"), /not linked to Utshob/);

    // Words never stop reminders; only the /stop command does.
    await say(CHATS.collector, "please don't stop the reminders");
    assert.equal((await User.findById(users.collector._id)).telegramReminders, true);
  });

  test("plain-word matching picks the more specific command first", () => {
    assert.equal(matchPlainWords("which pickups are late", "coordinator"), "/late");
    assert.equal(matchPlainWords("today's pickups", "collector"), "/today");
    assert.equal(matchPlainWords("my pickups", "coordinator"), "/pickups");
    assert.equal(matchPlainWords("my pickups", "collector"), "/today");
    assert.equal(matchPlainWords("my pickups", "host"), null);
    assert.equal(matchPlainWords("What’s new?", "donor"), "/updates");
    assert.equal(matchPlainWords("chocolate", "donor"), null);
  });
});
