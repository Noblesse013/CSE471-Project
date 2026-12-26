const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");
const { v2: cloudinary } = require("cloudinary");

const User = require("../models/User");
const Session = require("../models/Session");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { usernameBase, usernameProblem, normalizePhone, firstFreeUsername, accountIdCode, readAccountId } = require("../utils/accounts");

// The account profile: account ids, usernames, the profile form, password change and photo.
// Only the local in-memory database is used, and Cloudinary is replaced by a stub.
const PASSWORD = "password123";

let mongod;
let server;
let base;

const cookieOf = (res) => {
  const match = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie") || "");
  return match ? match[1] : null;
};

async function login(email, password = PASSWORD) {
  const res = await fetch(`${base}/api/auth/login`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
  return { status: res.status, cookie: cookieOf(res), body: await res.json() };
}

async function call(method, path, cookie, body) {
  const headers = {};
  if (cookie) headers.Cookie = `${COOKIE_NAME}=${cookie}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, cookie: cookieOf(res), body: await res.json().catch(() => undefined) };
}

let count = 0;
async function makeUser(fields = {}) {
  count += 1;
  return User.create({ name: `Person ${count}`, email: `person${count}@account.example.com`, passwordHash: await hashPassword(PASSWORD), role: "host", ...fields });
}

// Cloudinary stub: records uploads and deletions instead of sending anything.
const realUploader = { ...cloudinary.uploader };
const CLOUD_KEYS = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];
const savedCloudEnv = Object.fromEntries(CLOUD_KEYS.map((key) => [key, process.env[key]]));
const cloud = { uploads: [], destroyed: [] };

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_account_test" });
  await Promise.all([User.syncIndexes(), Session.syncIndexes()]);
  for (const key of CLOUD_KEYS) process.env[key] = "test";
  cloudinary.uploader.upload_stream = (options, callback) => ({
    end() {
      cloud.uploads.push(options);
      const publicId = `${options.folder}/a${cloud.uploads.length}`;
      setImmediate(() => callback(null, { secure_url: `https://res.cloudinary.com/demo/${publicId}`, public_id: publicId }));
    }
  });
  cloudinary.uploader.destroy = async (publicId) => { cloud.destroyed.push(publicId); };
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  Object.assign(cloudinary.uploader, realUploader);
  for (const [key, value] of Object.entries(savedCloudEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(() => {
  cloud.uploads = [];
  cloud.destroyed = [];
});

describe("rules", () => {
  test("starting usernames come from the email and fit the rules", () => {
    assert.equal(usernameBase("event.host@example.com"), "event.host");
    assert.equal(usernameBase("Rafi+Utshob__2026@x.com"), "rafi.utshob.2026");
    assert.equal(usernameBase("ab@x.com"), "ab.member");
    assert.equal(usernameBase("12345@x.com"), "user12345");
    assert.equal(usernameBase("admin@x.com"), "admin.user", "reserved names are not handed out");
    assert.equal(usernameBase("", "সামিরা"), "member");
    for (const email of ["event.host@example.com", "Rafi+Utshob__2026@x.com", "ab@x.com", "12345@x.com", "admin@x.com"]) {
      assert.equal(usernameProblem(usernameBase(email)), null, email);
    }
    assert.equal(firstFreeUsername("event.host", new Set(["event.host", "event.host2"])), "event.host3");
  });

  test("what makes a username unusable", () => {
    assert.equal(usernameProblem("demo.host"), null);
    assert.equal(usernameProblem("ab"), "A username is 3 to 30 characters.");
    assert.match(usernameProblem("demo host"), /letters, numbers, dots/);
    assert.match(usernameProblem(".demo"), /Start and end/);
    assert.match(usernameProblem("demo..host"), /two dots/);
    assert.match(usernameProblem("123456"), /one letter/);
    assert.match(usernameProblem("support"), /reserved/);
  });

  test("phone numbers are tidied, and Bangladeshi 01… numbers get +880", () => {
    assert.equal(normalizePhone("01712-345678"), "+8801712345678");
    assert.equal(normalizePhone("+880 1712 345678"), "+8801712345678");
    assert.equal(normalizePhone("8801712345678"), "+8801712345678");
    assert.equal(normalizePhone("+44 20 7946 0958"), "+442079460958");
    assert.equal(normalizePhone(""), "");
    assert.equal(normalizePhone("2079460958"), null, "another country's number needs its code");
    assert.equal(normalizePhone("call me"), null);
    assert.equal(normalizePhone("+1"), null);
  });

  test("account ids are UT- and 6 characters with no look-alikes", () => {
    const id = accountIdCode();
    assert.match(id, /^UT-[2-9A-Z]{6}$/);
    assert.equal(readAccountId(` ${id.toLowerCase()} `), id);
    assert.equal(readAccountId("UT-0000O0"), null);
  });
});

describe("account ids and usernames", () => {
  test("a new sign-up gets an account id and a username from the email, numbered if taken", async () => {
    const register = async (email) => {
      const res = await fetch(`${base}/api/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name: "Nabila Rahman", email, password: PASSWORD, confirmPassword: PASSWORD, role: "host" })
      });
      assert.equal(res.status, 201);
      return (await res.json()).data.user;
    };
    const first = await register("nabila@first.example.com");
    const second = await register("nabila@second.example.com");
    assert.match(first.accountId, /^UT-[2-9A-Z]{6}$/);
    assert.notEqual(first.accountId, second.accountId);
    assert.equal(first.username, "nabila");
    assert.equal(second.username, "nabila2");
    assert.equal(first.phone, "");
    assert.equal(first.avatarUrl, null);
  });

  test("an older account without them gets them at login, once", async () => {
    const _id = new mongoose.Types.ObjectId();
    await User.collection.insertOne({ _id, name: "Old Timer", email: "old.timer@account.example.com", passwordHash: await hashPassword(PASSWORD), role: "host", status: "active", sessionVersion: 0, isActive: true });
    const first = await login("old.timer@account.example.com");
    assert.equal(first.status, 200);
    const { accountId, username } = first.body.data.user;
    assert.match(accountId, /^UT-/);
    assert.equal(username, "old.timer");
    const me = await call("GET", "/api/auth/me", first.cookie);
    assert.equal(me.body.data.user.accountId, accountId, "never changes");
    assert.equal((await User.findById(_id)).username, "old.timer");
  });
});

describe("PATCH /api/account", () => {
  test("changes the name, username and phone; nothing else", async () => {
    const user = await makeUser();
    const { cookie } = await login(user.email);
    const res = await call("PATCH", "/api/account", cookie, { name: "  Rafi   Ahmed ", username: "@Rafi.Ahmed", phone: "01712-345678" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.user.name, "Rafi Ahmed");
    assert.equal(res.body.data.user.username, "rafi.ahmed");
    assert.equal(res.body.data.user.phone, "+8801712345678");

    for (const body of [{ email: "new@x.com" }, { role: "admin" }, { accountId: "UT-AAAAAA" }, { name: "Ok", status: "active" }]) {
      const refused = await call("PATCH", "/api/account", cookie, body);
      assert.equal(refused.status, 400, JSON.stringify(body));
      assert.match(refused.body.error.message, /can't be changed here/);
    }
    const fresh = await User.findById(user._id);
    assert.equal(fresh.role, "host");
    assert.equal(fresh.email, user.email);
    assert.equal(fresh.accountId, user.accountId);
  });

  test("refuses a bad name, username or phone, and a username someone else has", async () => {
    const other = await makeUser();
    const user = await makeUser();
    const { cookie } = await login(user.email);
    assert.equal((await call("PATCH", "/api/account", cookie, { name: "A" })).status, 400);
    assert.equal((await call("PATCH", "/api/account", cookie, { username: "no spaces" })).status, 400);
    assert.equal((await call("PATCH", "/api/account", cookie, { phone: "call me" })).status, 400);
    assert.equal((await call("PATCH", "/api/account", cookie, {})).status, 400);
    const taken = await call("PATCH", "/api/account", cookie, { username: other.username.toUpperCase() });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.error.code, "USERNAME_TAKEN");
    assert.equal((await call("PATCH", "/api/account", cookie, { username: user.username })).status, 200, "keeping your own is fine");
  });

  test("needs a login", async () => {
    assert.equal((await call("PATCH", "/api/account", null, { name: "Someone" })).status, 401);
    assert.equal((await call("GET", "/api/account/username?username=abc", null)).status, 401);
  });
});

describe("GET /api/account/username", () => {
  test("says whether a username is free, and why not", async () => {
    const other = await makeUser();
    const user = await makeUser();
    const { cookie } = await login(user.email);
    const check = async (username) => (await call("GET", `/api/account/username?username=${encodeURIComponent(username)}`, cookie)).body.data;
    assert.deepEqual(await check("brand.new"), { username: "brand.new", available: true, problem: null });
    assert.equal((await check(other.username)).available, false);
    assert.match((await check(other.username)).problem, /taken/);
    assert.equal((await check(user.username)).available, true, "your own");
    assert.match((await check("a")).problem, /3 to 30/);
  });
});

describe("POST /api/account/password", () => {
  test("needs the current password, then logs out other devices and keeps this one", async () => {
    const user = await makeUser();
    const here = await login(user.email);
    const phone = await login(user.email);
    const wrong = await call("POST", "/api/account/password", here.cookie, { currentPassword: "nope-nope", newPassword: "brand new pass", confirmPassword: "brand new pass" });
    assert.equal(wrong.status, 400);
    assert.equal(wrong.body.error.code, "WRONG_PASSWORD");
    assert.equal((await call("POST", "/api/account/password", here.cookie, { currentPassword: PASSWORD, newPassword: "short", confirmPassword: "short" })).status, 400);
    assert.equal((await call("POST", "/api/account/password", here.cookie, { currentPassword: PASSWORD, newPassword: "brand new pass", confirmPassword: "different pass" })).status, 400);
    assert.equal((await call("POST", "/api/account/password", here.cookie, { currentPassword: PASSWORD, newPassword: PASSWORD, confirmPassword: PASSWORD })).status, 400);

    const ok = await call("POST", "/api/account/password", here.cookie, { currentPassword: PASSWORD, newPassword: "brand new pass", confirmPassword: "brand new pass" });
    assert.equal(ok.status, 200, JSON.stringify(ok.body));
    assert.ok(ok.cookie, "this browser gets a fresh session");
    assert.equal((await call("GET", "/api/auth/me", ok.cookie)).status, 200);
    assert.equal((await call("GET", "/api/auth/me", phone.cookie)).status, 401, "the other device is logged out");
    assert.equal((await call("GET", "/api/auth/me", here.cookie)).status, 401, "the old session here is gone too");
    assert.equal((await login(user.email)).status, 401, "the old password no longer works");
    assert.equal((await login(user.email, "brand new pass")).status, 200);
  });

  test("five failed tries lock it for a while", async () => {
    const user = await makeUser();
    const { cookie } = await login(user.email);
    for (let i = 0; i < 5; i += 1) {
      assert.equal((await call("POST", "/api/account/password", cookie, { currentPassword: "wrong one", newPassword: "brand new pass", confirmPassword: "brand new pass" })).status, 400);
    }
    const locked = await call("POST", "/api/account/password", cookie, { currentPassword: PASSWORD, newPassword: "brand new pass", confirmPassword: "brand new pass" });
    assert.equal(locked.status, 429);
  });
});

describe("profile photo", () => {
  const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200)]);
  const EXE = Buffer.concat([Buffer.from("MZ"), Buffer.alloc(200)]);
  async function upload(cookie, bytes, type = "image/jpeg") {
    const form = new FormData();
    form.append("photo", new Blob([bytes], { type }), "me.jpg");
    const res = await fetch(`${base}/api/account/photo`, { method: "POST", body: form, headers: { Cookie: `${COOKIE_NAME}=${cookie}` } });
    return { status: res.status, body: await res.json() };
  }

  test("uploads, replaces (deleting the old file) and removes; never sends the storage id", async () => {
    const user = await makeUser();
    const { cookie } = await login(user.email);
    const first = await upload(cookie, JPG);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.match(first.body.data.user.avatarUrl, /^https:\/\/res\.cloudinary\.com\/demo\/utshob\/avatars\//);
    assert.ok(!JSON.stringify(first.body).includes("publicId"));
    const second = await upload(cookie, JPG);
    assert.notEqual(second.body.data.user.avatarUrl, first.body.data.user.avatarUrl);
    assert.equal(cloud.destroyed.length, 1, "the old photo is deleted");
    const removed = await call("DELETE", "/api/account/photo", cookie);
    assert.equal(removed.status, 200);
    assert.equal(removed.body.data.user.avatarUrl, null);
    assert.equal(cloud.destroyed.length, 2);
  });

  test("refuses files that aren't pictures", async () => {
    const user = await makeUser();
    const { cookie } = await login(user.email);
    const res = await upload(cookie, EXE, "image/jpeg");
    assert.equal(res.status, 400);
    assert.equal(cloud.uploads.length, 0);
  });
});
