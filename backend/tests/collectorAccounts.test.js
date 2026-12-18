const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Collector = require("../models/Collector");
const Session = require("../models/Session");
const { COOKIE_NAME } = require("../middleware/session");
const { hashPassword } = require("../utils/password");
const { loginAttempts } = require("../routes/api/authRoutes");

let mongod;
let server;
let base;
let users;
const cookies = {};

const PASSWORD = "collector-test-password";

async function api(method, path, body, { cookie } = {}) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = `${COOKIE_NAME}=${cookie}`;
  const res = await fetch(base + path, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  const setCookie = res.headers.get("set-cookie") || "";
  const match = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(setCookie);
  return { status: res.status, body: json, cookie: match ? match[1] : undefined, setCookie };
}

async function login(email, password = PASSWORD) {
  return api("POST", "/api/auth/login", { email, password });
}

const createBody = (overrides = {}) => ({
  name: "Karim Ahmed",
  phone: "+8801712345678",
  email: "karim.collector@test.org",
  serviceArea: "Gulshan",
  vehicleType: "motorbike",
  ...overrides
});

const createCollector = (cookie, overrides) => api("POST", "/api/collectors", createBody(overrides), { cookie });
const tokenFrom = (res) => res.body.data.setupPath.split("/").pop();

async function completeSetup(res, password = "collector-password") {
  return api("POST", "/api/collectors/setup", {
    token: tokenFrom(res),
    password,
    confirmPassword: password
  });
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_collector_accounts_test" });
  await Promise.all([User.syncIndexes(), Collector.syncIndexes(), Session.syncIndexes()]);

  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  const passwordHash = await hashPassword(PASSWORD);
  const created = await User.create([
    { name: "Coordinator One", email: "coord1@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "active" },
    { name: "Coordinator Two", email: "coord2@test.org", passwordHash, role: "coordinator", coordinatorType: "outreach", status: "active" },
    { name: "Pending Coordinator", email: "pending.coord@test.org", passwordHash, role: "coordinator", coordinatorType: "orphanage", status: "pending" },
    { name: "Test Host", email: "host@test.org", passwordHash, role: "host", status: "active" }
  ]);
  users = { coord1: created[0], coord2: created[1], pending: created[2], host: created[3] };

  for (const [key, email] of Object.entries({
    coord1: "coord1@test.org",
    coord2: "coord2@test.org",
    pending: "pending.coord@test.org",
    host: "host@test.org"
  })) {
    const res = await login(email);
    assert.equal(res.status, 200, `login as ${email}`);
    cookies[key] = res.cookie;
  }
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  loginAttempts.resetAll();
  await Collector.deleteMany({});
  const collectorUsers = await User.find({ role: "collector" }).select("_id");
  const ids = collectorUsers.map((user) => user._id);
  if (ids.length) await Session.deleteMany({ user: { $in: ids } });
  await User.deleteMany({ role: "collector" });
});

describe("coordinator collector accounts (#82)", () => {
  test("creates a linked login account and a one-time setup link", async () => {
    const res = await createCollector(cookies.coord1);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.collector.name, "Karim Ahmed");
    assert.equal(res.body.data.collector.email, "karim.collector@test.org");
    assert.equal(res.body.data.collector.phone, "+8801712345678");
    assert.equal(res.body.data.collector.hasAccount, true);
    assert.match(res.body.data.setupPath, /^\/collector\/setup\/[A-Za-z0-9_-]{43}$/);
    assert.equal(res.body.data.collector.setupTokenHash, undefined, "the raw token is never returned in the collector");

    const token = tokenFrom(res);
    const stored = await Collector.findOne({ email: "karim.collector@test.org" }).select("+setupTokenHash +setupTokenExpiresAt");
    assert.ok(stored);
    assert.equal(String(stored.coordinator), String(users.coord1._id));
    assert.ok(stored.user);
    assert.notEqual(stored.setupTokenHash, token, "only the token hash is stored");
    assert.ok(stored.setupTokenExpiresAt > new Date());

    const user = await User.findOne({ email: "karim.collector@test.org" });
    assert.ok(user);
    assert.equal(user.role, "collector");
    assert.equal(user.isActive, true);
    assert.equal(user.passwordHash, undefined, "the unusable password hash is never selected");
  });

  test("lists only the coordinator's own collectors and keeps phone numbers private", async () => {
    await createCollector(cookies.coord1, { name: "Karim One", email: "karim1@test.org" });
    await createCollector(cookies.coord1, { name: "Karim Two", email: "karim2@test.org" });
    await createCollector(cookies.coord2, { name: "Other Collector", email: "other@test.org" });

    const mine = await api("GET", "/api/collectors/mine", undefined, { cookie: cookies.coord1 });
    assert.equal(mine.status, 200);
    assert.equal(mine.body.count, 2);
    assert.deepEqual(mine.body.data.map((collector) => collector.name).sort(), ["Karim One", "Karim Two"]);
    assert.ok(mine.body.data.every((collector) => collector.phone === "+8801712345678"));

    const other = await api("GET", "/api/collectors/mine", undefined, { cookie: cookies.coord2 });
    assert.equal(other.body.count, 1);
    assert.equal(other.body.data[0].name, "Other Collector");

    assert.equal((await api("GET", "/api/collectors/mine", undefined, { cookie: cookies.host })).status, 403);
    assert.equal((await api("GET", "/api/collectors/mine")).status, 401);
    assert.equal((await api("GET", "/api/collectors", undefined, { cookie: cookies.coord1 })).status, 403, "the admin list stays admin-only");
  });

  test("only an approved coordinator can create or list collectors", async () => {
    const pending = await createCollector(cookies.pending);
    assert.equal(pending.status, 403);
    assert.equal(pending.body.error.code, "ACCOUNT_NOT_APPROVED");

    const host = await createCollector(cookies.host);
    assert.equal(host.status, 403);
    assert.equal(host.body.error.code, "NOT_ALLOWED");

    const loggedOut = await createCollector(undefined);
    assert.equal(loggedOut.status, 401);
    assert.equal(loggedOut.body.error.code, "LOGIN_REQUIRED");
  });

  test("validates fields and rejects duplicate emails", async () => {
    const missingEmail = await createCollector(cookies.coord1, { email: "" });
    assert.equal(missingEmail.status, 400);
    assert.match(missingEmail.body.error.message, /valid email/i);

    const shortName = await createCollector(cookies.coord1, { name: "K" });
    assert.equal(shortName.status, 400);

    const badVehicle = await createCollector(cookies.coord1, { vehicleType: "rocket" });
    assert.equal(badVehicle.status, 400);

    const first = await createCollector(cookies.coord1);
    assert.equal(first.status, 201);
    const duplicate = await createCollector(cookies.coord1, { name: "Another Karim" });
    assert.equal(duplicate.status, 409);
    assert.equal(duplicate.body.error.code, "EMAIL_TAKEN");

    const coordinatorEmail = await createCollector(cookies.coord1, { email: "coord2@test.org" });
    assert.equal(coordinatorEmail.status, 409);
    assert.equal(coordinatorEmail.body.error.code, "EMAIL_TAKEN");
  });

  test("the one-time link sets a password, logs the collector in, and cannot be reused", async () => {
    const created = await createCollector(cookies.coord1);
    const token = tokenFrom(created);

    const preview = await api("GET", `/api/collectors/setup/${token}`);
    assert.equal(preview.status, 200);
    assert.equal(preview.body.data.name, "Karim Ahmed");
    assert.equal(preview.body.data.email, "karim.collector@test.org");

    const setup = await api("POST", "/api/collectors/setup", {
      token,
      password: "collector-password",
      confirmPassword: "collector-password"
    });
    assert.equal(setup.status, 200);
    assert.equal(setup.body.data.user.role, "collector");
    assert.equal(setup.body.data.redirectTo, "/dashboard/collector");
    assert.ok(setup.cookie, "the collector is logged in after setup");

    const me = await api("GET", "/api/auth/me", undefined, { cookie: setup.cookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, "karim.collector@test.org");

    const loginAfter = await login("karim.collector@test.org", "collector-password");
    assert.equal(loginAfter.status, 200);
    assert.equal(loginAfter.body.data.redirectTo, "/dashboard/collector");

    const reused = await api("POST", "/api/collectors/setup", {
      token,
      password: "another-password",
      confirmPassword: "another-password"
    });
    assert.equal(reused.status, 404);
    assert.equal(reused.body.error.code, "SETUP_LINK_INVALID");

    const stored = await Collector.findOne({ email: "karim.collector@test.org" }).select("+setupTokenHash +setupTokenExpiresAt");
    assert.equal(stored.setupTokenHash, undefined);
    assert.equal(stored.setupTokenExpiresAt, undefined);
  });

  test("deactivation also blocks a setup link that was never used", async () => {
    const created = await createCollector(cookies.coord1);
    const token = tokenFrom(created);
    const id = created.body.data.collector._id;

    assert.equal((await api("GET", `/api/collectors/setup/${token}`)).status, 200);
    await api("POST", `/api/collectors/${id}/deactivate`, undefined, { cookie: cookies.coord1 });

    const preview = await api("GET", `/api/collectors/setup/${token}`);
    assert.equal(preview.status, 409);
    assert.equal(preview.body.error.code, "COLLECTOR_INACTIVE");

    const setup = await api("POST", "/api/collectors/setup", {
      token,
      password: "collector-password",
      confirmPassword: "collector-password"
    });
    assert.equal(setup.status, 404);
    assert.equal(setup.body.error.code, "SETUP_LINK_INVALID");

    const user = await User.findOne({ email: "karim.collector@test.org" });
    assert.equal(user.isActive, false);
  });

  test("an expired setup link is rejected", async () => {
    const created = await createCollector(cookies.coord1);
    const token = tokenFrom(created);
    await Collector.updateOne(
      { email: "karim.collector@test.org" },
      { $set: { setupTokenExpiresAt: new Date(Date.now() - 1000) } }
    );

    assert.equal((await api("GET", `/api/collectors/setup/${token}`)).status, 404);
    const setup = await api("POST", "/api/collectors/setup", {
      token,
      password: "collector-password",
      confirmPassword: "collector-password"
    });
    assert.equal(setup.status, 404);
    assert.equal(setup.body.error.code, "SETUP_LINK_INVALID");
  });

  test("only the owning coordinator can edit, deactivate, or reset the link", async () => {
    const created = await createCollector(cookies.coord1);
    const id = created.body.data.collector._id;

    assert.equal((await api("PATCH", `/api/collectors/${id}`, { name: "Hacked" }, { cookie: cookies.coord2 })).status, 404);
    assert.equal((await api("POST", `/api/collectors/${id}/deactivate`, undefined, { cookie: cookies.coord2 })).status, 404);
    assert.equal((await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord2 })).status, 404);

    const edited = await api("PATCH", `/api/collectors/${id}`, {
      name: "Karim Updated",
      phone: "+8801999999999",
      availability: "busy"
    }, { cookie: cookies.coord1 });
    assert.equal(edited.status, 200);
    assert.equal(edited.body.data.name, "Karim Updated");
    assert.equal(edited.body.data.phone, "+8801999999999");
    assert.equal(edited.body.data.availability, "busy");
    const editedUser = await User.findOne({ email: "karim.collector@test.org" });
    assert.equal(editedUser.name, "Karim Updated", "the login account's name follows the collector");

    const emailChange = await api("PATCH", `/api/collectors/${id}`, { email: "new@test.org" }, { cookie: cookies.coord1 });
    assert.equal(emailChange.status, 400);
    assert.equal(emailChange.body.error.code, "EMAIL_LOCKED");

    const badVehicle = await api("PATCH", `/api/collectors/${id}`, { vehicleType: "rocket" }, { cookie: cookies.coord1 });
    assert.equal(badVehicle.status, 400);

    const badActive = await api("PATCH", `/api/collectors/${id}`, { isActive: "yes" }, { cookie: cookies.coord1 });
    assert.equal(badActive.status, 400);
  });

  test("deactivation ends the collector session and blocks login; reactivation restores it", async () => {
    const created = await createCollector(cookies.coord1);
    const setup = await completeSetup(created);
    assert.equal(setup.status, 200);
    const id = created.body.data.collector._id;

    const deactivated = await api("POST", `/api/collectors/${id}/deactivate`, undefined, { cookie: cookies.coord1 });
    assert.equal(deactivated.status, 200);
    assert.equal(deactivated.body.data.isActive, false);
    assert.equal(deactivated.body.data.availability, "off_duty");

    const user = await User.findOne({ email: "karim.collector@test.org" });
    assert.equal(user.isActive, false);
    assert.ok(user.sessionVersion >= 1);
    const collector = await Collector.findById(id);
    assert.equal(Collector.isEligible(collector), false);

    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie: setup.cookie })).status, 401);
    const blocked = await login("karim.collector@test.org", "collector-password");
    assert.equal(blocked.status, 403);
    assert.equal(blocked.body.error.code, "ACCOUNT_DISABLED");

    assert.equal((await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord1 })).status, 409);

    const reactivated = await api("PATCH", `/api/collectors/${id}`, { isActive: true }, { cookie: cookies.coord1 });
    assert.equal(reactivated.status, 200);
    assert.equal(reactivated.body.data.isActive, true);
    assert.equal(reactivated.body.data.availability, "available");

    const loginAgain = await login("karim.collector@test.org", "collector-password");
    assert.equal(loginAgain.status, 200);
  });

  test("a new setup link replaces the old one", async () => {
    const created = await createCollector(cookies.coord1);
    const id = created.body.data.collector._id;
    const oldToken = tokenFrom(created);

    const reset = await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord1 });
    assert.equal(reset.status, 200);
    const newToken = reset.body.data.setupPath.split("/").pop();
    assert.notEqual(newToken, oldToken);

    assert.equal((await api("GET", `/api/collectors/setup/${oldToken}`)).status, 404);
    assert.equal((await api("GET", `/api/collectors/setup/${newToken}`)).status, 200);

    const setup = await api("POST", "/api/collectors/setup", {
      token: newToken,
      password: "collector-password",
      confirmPassword: "collector-password"
    });
    assert.equal(setup.status, 200);
  });
});

describe("collectors set their own availability (#119)", () => {
  const Notification = require("../models/Notification");
  const Pickup = require("../models/Pickup");

  async function collectorSession(overrides) {
    const created = await createCollector(cookies.coord1, overrides);
    const setup = await completeSetup(created);
    assert.equal(setup.status, 200);
    return { id: created.body.data.collector._id, cookie: setup.cookie };
  }

  test("a collector sees and changes their own availability; the coordinator is told", async () => {
    const { id, cookie } = await collectorSession();
    let res = await api("GET", "/api/collectors/me", undefined, { cookie });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.collector.availability, "available");
    assert.equal(res.body.data.activePickups, 0);

    res = await api("PATCH", "/api/collectors/me/availability", { availability: "busy" }, { cookie });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.collector.availability, "busy");
    assert.equal((await Collector.findById(id)).availability, "busy");

    const note = await Notification.findOne({ user: users.coord1._id }).sort({ createdAt: -1 });
    assert.match(note.message, /Karim Ahmed is now busy/);

    // The coordinator's list shows it, so the assign panel greys them out.
    res = await api("GET", "/api/collectors/mine", undefined, { cookie: cookies.coord1 });
    assert.equal(res.body.data.find((c) => c._id === id).availability, "busy");
  });

  test("going off duty with an active pickup keeps the pickup and warns the coordinator", async () => {
    const { id, cookie } = await collectorSession({ email: "busy.collector@test.org" });
    await Pickup.create({
      coordinator: users.coord1._id, collector: id, foodName: "Rice and dal", quantity: 20, unit: "meal_box",
      pickupLocation: "Road 7, Dhanmondi", destination: "Apon Shishu Nibash", scheduledPickupTime: new Date(Date.now() + 3600e3),
      status: "assigned"
    });

    const res = await api("PATCH", "/api/collectors/me/availability", { availability: "off_duty" }, { cookie });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.activePickups, 1);
    assert.equal(await Pickup.countDocuments({ collector: id, status: "assigned" }), 1, "the pickup stays assigned");

    const note = await Notification.findOne({ user: users.coord1._id }).sort({ createdAt: -1 });
    assert.match(note.message, /off duty\. They still have 1 active pickup\./);
    await Pickup.deleteMany({});
  });

  test("bad values, other fields and other roles are refused", async () => {
    const { cookie } = await collectorSession({ email: "strict.collector@test.org" });
    let res = await api("PATCH", "/api/collectors/me/availability", { availability: "sleeping" }, { cookie });
    assert.equal(res.status, 400);
    res = await api("PATCH", "/api/collectors/me/availability", { availability: "busy", isActive: false }, { cookie });
    assert.equal(res.status, 400);

    res = await api("PATCH", "/api/collectors/me/availability", { availability: "busy" }, { cookie: cookies.coord1 });
    assert.equal(res.status, 403);
    res = await api("GET", "/api/collectors/me", undefined, { cookie: cookies.host });
    assert.equal(res.status, 403);
    res = await api("GET", "/api/collectors/me");
    assert.equal(res.status, 401);
  });
});

describe("the setup link is emailed to the collector (#140)", () => {
  const mailer = require("../utils/mailer");
  const { frontendUrl } = require("../utils/checkout");
  const { setupLinkEmail } = require("../utils/collectorSetupEmail");

  // A stubbed mailer: never a real inbox. `fail` makes the next sends throw, like a mail server
  // that is down.
  let sent;
  let fail;
  const stub = {
    sendMail: async (message) => {
      if (fail) throw new Error("SMTP connection refused");
      sent.push(message);
    }
  };

  beforeEach(() => {
    sent = [];
    fail = false;
    mailer.useTransport(stub);
  });

  after(() => mailer.useTransport(null));

  const linkIn = (message) => /(https?:\/\/\S+\/collector\/setup\/[A-Za-z0-9_-]{43})/.exec(message.text)[1];
  // Lets the next new-link email through, as if the last one went out over a minute ago.
  const minuteLater = (id) => Collector.updateOne({ _id: id }, { $set: { setupLinkEmailedAt: new Date(Date.now() - 61000) } });

  test("adding a collector emails a working link to the address the coordinator entered", async () => {
    const res = await createCollector(cookies.coord1);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.emailed, true);
    assert.match(res.body.message, /emailed the one-time setup link to karim\.collector@test\.org/);
    assert.match(res.body.data.setupPath, /^\/collector\/setup\/[A-Za-z0-9_-]{43}$/, "the link is still returned for Copy");

    assert.equal(sent.length, 1);
    const [message] = sent;
    assert.equal(message.to, "karim.collector@test.org", "only the collector's own address");
    const link = `${frontendUrl()}${res.body.data.setupPath}`;
    assert.equal(linkIn(message), link);
    assert.ok(message.html.includes(`href="${link}"`), "the link is a button in the HTML too");
    assert.match(message.subject, /Coordinator One added you as a collector/);
    assert.match(message.text, /Coordinator One added you as a food collector/);
    assert.match(message.text, /works once and expires in 7 days/);
    assert.match(message.text, /If you weren't expecting this, you can ignore this email\./);

    // The emailed link opens the setup page, sets a password, and logs the collector in.
    const token = linkIn(message).split("/").pop();
    assert.equal((await api("GET", `/api/collectors/setup/${token}`)).status, 200);
    const setup = await api("POST", "/api/collectors/setup", { token, password: "collector-password", confirmPassword: "collector-password" });
    assert.equal(setup.status, 200);
    assert.equal((await login("karim.collector@test.org", "collector-password")).status, 200);
  });

  test("adding still works when the email can't be sent, and the token is never logged", async () => {
    fail = true;
    const logged = [];
    const realError = console.error;
    console.error = (...args) => logged.push(args.join(" "));
    let res;
    try {
      res = await createCollector(cookies.coord1);
    } finally {
      console.error = realError;
    }

    assert.equal(res.status, 201);
    assert.equal(res.body.data.emailed, false);
    assert.match(res.body.message, /Send them the one-time setup link/);
    assert.ok(await Collector.exists({ email: "karim.collector@test.org" }), "the collector is still added");
    const token = tokenFrom(res);
    assert.equal((await api("GET", `/api/collectors/setup/${token}`)).status, 200, "the copied link still works");
    assert.ok(logged.some((line) => line.includes("SMTP connection refused")), "the failure is logged");
    assert.ok(logged.every((line) => !line.includes(token)), "the token never appears in the log");
  });

  test("with no mail settings, adding a collector works and nothing is sent", async () => {
    mailer.useTransport(null);
    const res = await createCollector(cookies.coord1);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.emailed, false);
    assert.equal(sent.length, 0);
    assert.match(res.body.data.setupPath, /^\/collector\/setup\//);

    // New setup link: no email, and no once-a-minute limit without email.
    const id = res.body.data.collector._id;
    for (let i = 0; i < 2; i += 1) {
      const reset = await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord1 });
      assert.equal(reset.status, 200);
      assert.equal(reset.body.data.emailed, false);
    }
  });

  test("a new setup link is emailed, and the old link stops working", async () => {
    const created = await createCollector(cookies.coord1);
    const id = created.body.data.collector._id;
    const oldToken = tokenFrom(created);
    await minuteLater(id);

    const reset = await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord1 });
    assert.equal(reset.status, 200);
    assert.equal(reset.body.data.emailed, true);
    assert.match(reset.body.message, /New setup link emailed to karim\.collector@test\.org/);

    assert.equal(sent.length, 2);
    const message = sent[1];
    assert.equal(message.to, "karim.collector@test.org");
    assert.equal(message.subject, "Your new Utshob setup link");
    assert.match(message.text, /Any earlier link no longer works/);
    assert.equal(linkIn(message), `${frontendUrl()}${reset.body.data.setupPath}`);

    assert.equal((await api("GET", `/api/collectors/setup/${oldToken}`)).status, 404, "the old link is invalid");
    assert.equal((await api("GET", `/api/collectors/setup/${linkIn(message).split("/").pop()}`)).status, 200);
  });

  test("at most one setup-link email per collector per minute", async () => {
    const created = await createCollector(cookies.coord1);
    const id = created.body.data.collector._id;
    const token = tokenFrom(created);

    // Straight after the first email: refused, and the emailed link keeps working.
    const tooSoon = await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord1 });
    assert.equal(tooSoon.status, 429);
    assert.equal(tooSoon.body.error.code, "SETUP_LINK_TOO_SOON");
    assert.equal(sent.length, 1);
    assert.equal((await api("GET", `/api/collectors/setup/${token}`)).status, 200);

    // A minute later it works. A send that fails doesn't hold up the next try.
    await minuteLater(id);
    fail = true;
    const failed = await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord1 });
    assert.equal(failed.status, 200);
    assert.equal(failed.body.data.emailed, false);
    fail = false;
    const retried = await api("POST", `/api/collectors/${id}/setup-link`, undefined, { cookie: cookies.coord1 });
    assert.equal(retried.status, 200);
    assert.equal(retried.body.data.emailed, true);
    assert.equal(sent.length, 2);
  });

  test("names in the email are escaped in the HTML", () => {
    const { html, text } = setupLinkEmail({
      collectorName: "<b>Karim</b>",
      coordinatorName: "Hope & Co",
      link: "http://localhost:5173/collector/setup/abc",
      days: 7
    });
    assert.ok(html.includes("Hello &lt;b&gt;Karim&lt;/b&gt;,"));
    assert.ok(html.includes("Hope &amp; Co added you"));
    assert.ok(!html.includes("<b>Karim</b>"));
    assert.match(text, /^Hello <b>Karim<\/b>,/, "plain text stays as typed");
  });
});
