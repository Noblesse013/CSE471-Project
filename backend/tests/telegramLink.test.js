const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const TelegramLinkCode = require("../models/TelegramLinkCode");
const Session = require("../models/Session");
const { COOKIE_NAME } = require("../middleware/session");
const { hashPassword } = require("../utils/password");

// #86: a user links Telegram with a one-time code, the bot receives /start and /stop through the
// webhook, and settings can link/unlink/toggle reminders. Telegram itself is mocked.

const BOT = "utshob_test_bot";
const SECRET = "test-webhook-secret";
const PASSWORD = "telegram-test-password";

let mongod;
let server;
let base;
let users;
const cookies = {};
const realFetch = global.fetch;
let telegramCalls = [];
let telegramFails = false;

process.env.TELEGRAM_BOT_TOKEN = "123456:test-token";
process.env.TELEGRAM_BOT_USERNAME = BOT;
process.env.TELEGRAM_WEBHOOK_SECRET = SECRET;

// Only api.telegram.org is mocked; the test's own requests still reach the local server.
global.fetch = async (url, options = {}) => {
  const target = String(url);
  if (target.startsWith("https://api.telegram.org/")) {
    telegramCalls.push({ url: target, body: options.body ? JSON.parse(options.body) : null });
    if (telegramFails) throw new Error("Telegram is down");
    return new Response(JSON.stringify({ ok: true, result: { message_id: telegramCalls.length } }), {
      status: 200,
      headers: { "content-type": "application/json" }
    });
  }
  return realFetch(url, options);
};

async function api(method, path, body, { cookie, headers = {} } = {}) {
  const requestHeaders = { ...headers };
  if (body !== undefined) requestHeaders["Content-Type"] = "application/json";
  if (cookie) requestHeaders.Cookie = `${COOKIE_NAME}=${cookie}`;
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
  return { status: res.status, body: json, setCookie: res.headers.get("set-cookie") || "" };
}

async function login(email) {
  const res = await api("POST", "/api/auth/login", { email, password: PASSWORD });
  const match = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.setCookie);
  assert.ok(match, `login failed for ${email}: ${res.status} ${JSON.stringify(res.body)}`);
  return match[1];
}

const startUpdate = (chatId, text) => ({
  update_id: 1,
  message: { message_id: 1, chat: { id: chatId, type: "private" }, text }
});

function webhook(update, secret = SECRET) {
  const headers = secret ? { "X-Telegram-Bot-Api-Secret-Token": secret } : {};
  return api("POST", "/api/telegram/webhook", update, { headers });
}

async function issueCode(cookie) {
  const res = await api("POST", "/api/telegram/link-code", undefined, { cookie });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data;
}

function lastReply() {
  const call = telegramCalls[telegramCalls.length - 1];
  return call && call.body ? call.body.text : "";
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_telegram_link_test" });
  await Promise.all([User.syncIndexes(), TelegramLinkCode.syncIndexes(), Session.syncIndexes()]);

  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = await hashPassword(PASSWORD);
  const created = await User.create([
    { name: "Coordinator One", email: "coord@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Collector One", email: "collector@test.org", passwordHash, role: "collector", status: "active" },
    { name: "Donor One", email: "donor@test.org", passwordHash, role: "donor", status: "active" },
    { name: "Host One", email: "host@test.org", passwordHash, role: "host", status: "active" }
  ]);
  users = { coord: created[0], collector: created[1], donor: created[2], host: created[3] };

  for (const [key, email] of Object.entries({
    coord: "coord@test.org",
    collector: "collector@test.org",
    donor: "donor@test.org",
    host: "host@test.org"
  })) {
    cookies[key] = await login(email);
  }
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
  await TelegramLinkCode.deleteMany({});
  await User.updateMany(
    {},
    { $unset: { telegramChatId: 1 }, $set: { telegramReminders: false, telegramLinkedAt: null } }
  );
  telegramCalls = [];
  telegramFails = false;
});

describe("Telegram linking (#86)", () => {
  test("status requires a login and starts unlinked", async () => {
    let res = await api("GET", "/api/telegram/status");
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, "AUTH_REQUIRED");

    res = await api("GET", "/api/telegram/status", undefined, { cookie: cookies.coord });
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, {
      linked: false,
      reminders: false,
      canUseReminders: true,
      linkedAt: null,
      botUsername: BOT
    });
  });

  test("a link code is one-time, expires after 15 minutes, and is stored only as a hash", async () => {
    const data = await issueCode(cookies.coord);
    assert.match(data.code, /^[A-Za-z0-9_-]{32}$/);
    assert.equal(data.startUrl, `https://t.me/${BOT}?start=${data.code}`);
    const minutes = (new Date(data.expiresAt) - Date.now()) / 60000;
    assert.ok(minutes > 14 && minutes <= 15, `expires in ${minutes} minutes`);

    const stored = await TelegramLinkCode.findOne({});
    assert.notEqual(stored.codeHash, data.code);
    assert.equal(stored.code, undefined);

    // Asking again replaces the first code, so an old screenshot stops working.
    const second = await issueCode(cookies.coord);
    let res = await webhook(startUpdate(111, `/start ${data.code}`));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /invalid or has expired/);

    res = await webhook(startUpdate(111, `/start ${second.code}`));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /Telegram linked/);
  });

  test("an expired code is refused", async () => {
    const data = await issueCode(cookies.coord);
    await TelegramLinkCode.updateOne({}, { $set: { expiresAt: new Date(Date.now() - 1000) } });

    const res = await webhook(startUpdate(111, `/start ${data.code}`));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /invalid or has expired/);

    const user = await User.findById(users.coord._id).select("+telegramChatId");
    assert.equal(user.telegramChatId, undefined);
  });

  test("the webhook rejects a missing or wrong secret", async () => {
    let res = await webhook(startUpdate(111, "/start x"), "");
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, "TELEGRAM_BAD_SECRET");

    res = await webhook(startUpdate(111, "/start x"), "wrong-secret");
    assert.equal(res.status, 401);

    res = await webhook(startUpdate(111, "/stop"));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });
  });

  test("/start links the chat and turns reminders on; /stop turns them off", async () => {
    const data = await issueCode(cookies.coord);
    let res = await webhook(startUpdate(555, `/start ${data.code}`));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /Reminders are on/);

    let user = await User.findById(users.coord._id).select("+telegramChatId");
    assert.equal(user.telegramChatId, "555");
    assert.equal(user.telegramReminders, true);
    assert.ok(user.telegramLinkedAt instanceof Date);

    res = await api("GET", "/api/telegram/status", undefined, { cookie: cookies.coord });
    assert.equal(res.body.data.linked, true);
    assert.equal(res.body.data.reminders, true);

    res = await webhook(startUpdate(555, "/stop"));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /Reminders are off/);

    user = await User.findById(users.coord._id).select("+telegramChatId");
    assert.equal(user.telegramReminders, false);
  });

  test("one Telegram chat cannot be linked to two accounts", async () => {
    const first = await issueCode(cookies.coord);
    await webhook(startUpdate(777, `/start ${first.code}`));

    const second = await issueCode(cookies.donor);
    const res = await webhook(startUpdate(777, `/start ${second.code}`));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /already linked/);

    const donor = await User.findById(users.donor._id).select("+telegramChatId");
    assert.equal(donor.telegramChatId, undefined);
  });

  test("the database refuses a second account on the same chat (two links at once)", async () => {
    await User.init(); // make sure the unique index exists before testing it
    await User.updateOne({ _id: users.host._id }, { $set: { telegramChatId: "999" } });
    await assert.rejects(
      User.updateOne({ _id: users.donor._id }, { $set: { telegramChatId: "999" } }),
      (error) => error.code === 11000
    );
    // Unlinked users have no chat id, and any number of them is fine (sparse index).
    await User.updateOne({ _id: users.host._id }, { $unset: { telegramChatId: 1 } });
    assert.equal(await User.countDocuments({ telegramChatId: "999" }), 0);
  });

  test("settings can toggle reminders, unlink, and validate input", async () => {
    const data = await issueCode(cookies.collector);
    await webhook(startUpdate(888, `/start ${data.code}`));

    let res = await api("PATCH", "/api/telegram/reminders", { enabled: false }, { cookie: cookies.collector });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.reminders, false);

    res = await api("PATCH", "/api/telegram/reminders", { enabled: true }, { cookie: cookies.collector });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.reminders, true);

    res = await api("PATCH", "/api/telegram/reminders", { enabled: "yes" }, { cookie: cookies.collector });
    assert.equal(res.status, 400);

    res = await api("POST", "/api/telegram/unlink", undefined, { cookie: cookies.collector });
    assert.equal(res.status, 200);

    const user = await User.findById(users.collector._id).select("+telegramChatId");
    assert.equal(user.telegramChatId, undefined);
    assert.equal(user.telegramReminders, false);

    res = await api("PATCH", "/api/telegram/reminders", { enabled: true }, { cookie: cookies.collector });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "TELEGRAM_NOT_LINKED");
  });

  test("hosts can link but reminders wait for the plan check (#76)", async () => {
    const data = await issueCode(cookies.host);
    await webhook(startUpdate(999, `/start ${data.code}`));
    assert.match(lastReply(), /need a paid plan/);

    const user = await User.findById(users.host._id).select("+telegramChatId");
    assert.equal(user.telegramChatId, "999");
    assert.equal(user.telegramReminders, false);

    const status = await api("GET", "/api/telegram/status", undefined, { cookie: cookies.host });
    assert.equal(status.body.data.linked, true);
    assert.equal(status.body.data.canUseReminders, false);

    const res = await api("PATCH", "/api/telegram/reminders", { enabled: true }, { cookie: cookies.host });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, "PLAN_LIMIT_REACHED");
  });

  test("a Telegram failure never fails the webhook", async () => {
    const data = await issueCode(cookies.coord);
    telegramFails = true;

    const res = await webhook(startUpdate(444, `/start ${data.code}`));
    assert.equal(res.status, 200);
    assert.deepEqual(res.body, { ok: true });

    const user = await User.findById(users.coord._id).select("+telegramChatId");
    assert.equal(user.telegramChatId, "444");
  });

  test("a group chat cannot link an account", async () => {
    const data = await issueCode(cookies.coord);
    const res = await webhook({
      update_id: 1,
      message: { message_id: 1, chat: { id: 123, type: "group" }, text: `/start ${data.code}` }
    });
    assert.equal(res.status, 200);
    assert.match(lastReply(), /private chat/);

    const user = await User.findById(users.coord._id).select("+telegramChatId");
    assert.equal(user.telegramChatId, undefined);
  });

  test("missing Telegram configuration is reported, not crashed", async () => {
    let res;
    const username = process.env.TELEGRAM_BOT_USERNAME;
    delete process.env.TELEGRAM_BOT_USERNAME;
    try {
      res = await api("POST", "/api/telegram/link-code", undefined, { cookie: cookies.coord });
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, "TELEGRAM_NOT_SET_UP");
    } finally {
      process.env.TELEGRAM_BOT_USERNAME = username;
    }

    const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
    delete process.env.TELEGRAM_WEBHOOK_SECRET;
    try {
      res = await webhook(startUpdate(111, "/start x"));
      assert.equal(res.status, 503);
      assert.equal(res.body.error.code, "TELEGRAM_NOT_SET_UP");
    } finally {
      process.env.TELEGRAM_WEBHOOK_SECRET = secret;
    }
  });
});

describe("Telegram /help and /status", () => {
  test("/help lists the commands, and an unknown command points to /help", async () => {
    let res = await webhook(startUpdate(123, "/help"));
    assert.equal(res.status, 200);
    const help = lastReply();
    for (const command of ["/status", "/stop", "/help"]) assert.ok(help.includes(command), `help lists ${command}`);

    res = await webhook(startUpdate(123, "/whatever"));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /\/help/);
  });

  test("/status in an unlinked chat says how to link", async () => {
    const res = await webhook(startUpdate(321, "/status"));
    assert.equal(res.status, 200);
    assert.match(lastReply(), /not linked to Utshob/);
    assert.match(lastReply(), /Settings → Telegram/);
  });

  test("/status shows the linked account and follows /stop", async () => {
    const data = await issueCode(cookies.coord);
    await webhook(startUpdate(654, `/start ${data.code}`));

    await webhook(startUpdate(654, "/status"));
    let reply = lastReply();
    assert.match(reply, /Linked to Coordinator One \(coordinator\)/);
    assert.match(reply, /Reminders: on/);
    assert.match(reply, /Linked since /);
    assert.ok(!reply.includes("coord@test.org"), "status never shows the email");

    await webhook(startUpdate(654, "/stop"));
    await webhook(startUpdate(654, "/status"));
    reply = lastReply();
    assert.match(reply, /Reminders: off/);
    assert.match(reply, /Turn them on in Settings/);
  });

  test("/status for a host says reminders need a paid plan (#76)", async () => {
    const data = await issueCode(cookies.host);
    await webhook(startUpdate(987, `/start ${data.code}`));
    await webhook(startUpdate(987, "/status"));
    assert.match(lastReply(), /Linked to Host One \(host\)/);
    assert.match(lastReply(), /need a paid plan/);
  });

  test("commands picked from the menu with the bot's name still work", async () => {
    const data = await issueCode(cookies.donor);
    await webhook(startUpdate(246, `/start ${data.code}`));
    await webhook(startUpdate(246, `/STATUS@${BOT}`));
    assert.match(lastReply(), /Linked to Donor One \(donor\)/);
    await webhook(startUpdate(246, `/help@${BOT}`));
    assert.match(lastReply(), /Here's what I can do/);
  });
});
