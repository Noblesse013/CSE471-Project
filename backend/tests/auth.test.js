const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Session = require("../models/Session");
const { createAdmin } = require("../scripts/createAdmin");
const { hashPassword, verifyPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { loginAttempts } = require("../routes/api/authRoutes");

let mongod;
let server;
let base;

// cookie: send this session cookie. Returns the response plus the cookie the server set, if any.
async function api(method, path, body, { cookie, raw, headers: extra = {} } = {}) {
  const headers = { ...extra };
  if (body !== undefined || raw !== undefined) headers["Content-Type"] = "application/json";
  if (cookie) headers.Cookie = `${COOKIE_NAME}=${cookie}`;
  const res = await fetch(base + path, {
    method,
    headers,
    body: raw !== undefined ? raw : body !== undefined ? JSON.stringify(body) : undefined
  });
  const setCookie = res.headers.get("set-cookie") || "";
  const match = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(setCookie);
  let json;
  try {
    json = JSON.parse(await res.text());
  } catch {
    json = undefined;
  }
  return { status: res.status, body: json, cookie: match ? match[1] : undefined, setCookie, headers: res.headers };
}

const code = (res) => res.body && res.body.error && res.body.error.code;

const signup = (overrides = {}) => ({
  name: "Tareq Sujat",
  email: "tareq@example.com",
  password: "correct horse",
  confirmPassword: "correct horse",
  role: "host",
  ...overrides
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_auth_test" });
  await Promise.all([User.syncIndexes(), Session.syncIndexes()]);
  // Fixed here so a developer's own CLIENT_URL in .env can't change the CORS test (dotenv never overrides it).
  process.env.CLIENT_URL = "http://localhost:5173";
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), Session.deleteMany({})]);
  loginAttempts.resetAll();
});

describe("password hashing", () => {
  test("stores a salted scrypt hash, never the password", async () => {
    const a = await hashPassword("correct horse");
    const b = await hashPassword("correct horse");
    assert.match(a, /^scrypt\$/);
    assert.ok(!a.includes("correct horse"));
    assert.notEqual(a, b, "each hash gets its own salt");
    assert.equal(await verifyPassword("correct horse", a), true);
    assert.equal(await verifyPassword("wrong horse", a), false);
    assert.equal(await verifyPassword("correct horse", "garbage"), false);
  });
});

describe("POST /api/auth/register", () => {
  test("creates the user, hashes the password, and logs them in", async () => {
    const res = await api("POST", "/api/auth/register", signup({ email: "  Tareq@Example.COM " }));
    assert.equal(res.status, 201);
    assert.equal(res.body.data.user.email, "tareq@example.com");
    assert.equal(res.body.data.user.role, "host");
    assert.equal(res.body.data.user.status, "active");
    assert.equal(res.body.data.redirectTo, "/dashboard/host");
    assert.equal(res.body.data.user.passwordHash, undefined, "the hash is never sent back");
    assert.ok(res.cookie, "a session cookie is set");
    assert.match(res.setCookie, /HttpOnly/i);
    assert.match(res.setCookie, /SameSite=Lax/i);

    const stored = await User.findOne({ email: "tareq@example.com" }).select("+passwordHash");
    assert.notEqual(stored.passwordHash, "correct horse");
    assert.equal(await verifyPassword("correct horse", stored.passwordHash), true);

    const me = await api("GET", "/api/auth/me", undefined, { cookie: res.cookie });
    assert.equal(me.status, 200);
    assert.equal(me.body.data.user.email, "tareq@example.com");
  });

  test("vendors and coordinators start as pending verification", async () => {
    for (const role of ["vendor", "coordinator"]) {
      const extra = role === "coordinator" ? { coordinatorType: "orphanage" } : {};
      const res = await api("POST", "/api/auth/register", signup({ email: `${role}@example.com`, role, ...extra }));
      assert.equal(res.status, 201);
      assert.equal(res.body.data.user.status, "pending");
    }
    const donor = await api("POST", "/api/auth/register", signup({ email: "donor@example.com", role: "donor" }));
    assert.equal(donor.body.data.user.status, "active");
  });

  test("coordinators must say whether they are an orphanage or outreach coordinator", async () => {
    const ok = await api("POST", "/api/auth/register", signup({ role: "coordinator", coordinatorType: "outreach" }));
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.user.coordinatorType, "outreach");

    const host = await api("POST", "/api/auth/register", signup({ email: "host@example.com" }));
    assert.equal(host.body.data.user.coordinatorType, null);

    for (const overrides of [
      { email: "c1@example.com", role: "coordinator" },
      { email: "c2@example.com", role: "coordinator", coordinatorType: "school" },
      { email: "c3@example.com", role: "host", coordinatorType: "orphanage" }
    ]) {
      const res = await api("POST", "/api/auth/register", signup(overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
      assert.match(res.body.error.message, /coordinatorType/);
    }
    await assert.rejects(User.create({ name: "No Type", email: "c4@example.com", role: "coordinator", passwordHash: "x" }), /coordinatorType/);
  });

  test("admin accounts cannot be created through registration", async () => {
    const res = await api("POST", "/api/auth/register", signup({ role: "admin" }));
    assert.equal(res.status, 400);
    assert.equal(code(res), "VALIDATION_ERROR");
    assert.equal(await User.countDocuments(), 0);
  });

  test("collector accounts cannot be created through registration", async () => {
    // A coordinator creates collectors (#82); the public form must not offer the role.
    const res = await api("POST", "/api/auth/register", signup({ role: "collector" }));
    assert.equal(res.status, 400);
    assert.equal(code(res), "VALIDATION_ERROR");
    assert.match(res.body.error.message, /Role must be one of: host, vendor, donor, coordinator\./);
    assert.equal(await User.countDocuments(), 0);
  });

  test("rejects a duplicate email, ignoring case", async () => {
    assert.equal((await api("POST", "/api/auth/register", signup())).status, 201);
    const again = await api("POST", "/api/auth/register", signup({ email: "TAREQ@example.com" }));
    assert.equal(again.status, 409);
    assert.equal(code(again), "EMAIL_TAKEN");
  });

  test("simultaneous sign-ups with one email create one account", async () => {
    const results = await Promise.all([1, 2, 3].map(() => api("POST", "/api/auth/register", signup())));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409, 409]);
    assert.equal(await User.countDocuments(), 1);
  });

  test("validates name, email, password length, matching passwords and role", async () => {
    const cases = [
      { name: "T" },
      { email: "not-an-email" },
      { password: "short", confirmPassword: "short" },
      { password: "x".repeat(129), confirmPassword: "x".repeat(129) },
      { confirmPassword: "something else" },
      { role: "superuser" },
      { role: undefined },
      { password: 12345678, confirmPassword: 12345678 }
    ];
    for (const overrides of cases) {
      const res = await api("POST", "/api/auth/register", signup(overrides));
      assert.equal(res.status, 400, JSON.stringify(overrides));
      assert.equal(code(res), "VALIDATION_ERROR");
      assert.equal(res.cookie, undefined);
    }
    assert.equal(await User.countDocuments(), 0);
  });

  test("malformed JSON gets a JSON error", async () => {
    const res = await api("POST", "/api/auth/register", undefined, { raw: "{bad" });
    assert.equal(res.status, 400);
    assert.equal(code(res), "MALFORMED_JSON");
  });
});

describe("POST /api/auth/login", () => {
  beforeEach(async () => {
    await api("POST", "/api/auth/register", signup({ role: "vendor" }));
    await Session.deleteMany({});
  });

  test("logs in with the right password and points to the role's dashboard", async () => {
    const res = await api("POST", "/api/auth/login", { email: "TAREQ@example.com ", password: "correct horse" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.role, "vendor");
    assert.equal(res.body.data.user.status, "pending");
    assert.equal(res.body.data.redirectTo, "/dashboard/vendor");
    assert.ok(res.cookie);
    assert.equal(await Session.countDocuments(), 1);
  });

  test("a collector logs in and is sent to the collector dashboard", async () => {
    await User.create({
      name: "Collector One",
      email: "collector@example.com",
      passwordHash: await hashPassword("correct horse"),
      role: "collector",
      status: "active"
    });
    const res = await api("POST", "/api/auth/login", { email: "collector@example.com", password: "correct horse" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.role, "collector");
    assert.equal(res.body.data.redirectTo, "/dashboard/collector");
  });

  test("gives the same error for a wrong password and an unknown email", async () => {
    const wrongPassword = await api("POST", "/api/auth/login", { email: "tareq@example.com", password: "wrong horse" });
    const unknownEmail = await api("POST", "/api/auth/login", { email: "nobody@example.com", password: "correct horse" });
    for (const res of [wrongPassword, unknownEmail]) {
      assert.equal(res.status, 401);
      assert.equal(code(res), "INVALID_CREDENTIALS");
      assert.equal(res.body.error.message, "Incorrect email or password.");
      assert.equal(res.cookie, undefined);
    }
    assert.equal(await Session.countDocuments(), 0);
  });

  test("requires email and password as text", async () => {
    for (const body of [{}, { email: "tareq@example.com" }, { email: { $ne: "" }, password: { $ne: "" } }]) {
      const res = await api("POST", "/api/auth/login", body);
      assert.equal(res.status, 400, JSON.stringify(body));
    }
  });

  test("logging in again replaces the browser's old session", async () => {
    const first = await api("POST", "/api/auth/login", { email: "tareq@example.com", password: "correct horse" });
    const second = await api("POST", "/api/auth/login", { email: "tareq@example.com", password: "correct horse" }, { cookie: first.cookie });
    assert.notEqual(first.cookie, second.cookie);
    assert.equal(await Session.countDocuments(), 1);
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie: first.cookie })).status, 401);
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie: second.cookie })).status, 200);
  });

  test("after 10 failed logins from one address, even the right password gets 429", async () => {
    for (let i = 0; i < 10; i += 1) {
      assert.equal((await api("POST", "/api/auth/login", { email: "tareq@example.com", password: `guess ${i}` })).status, 401);
    }
    const blocked = await api("POST", "/api/auth/login", { email: "tareq@example.com", password: "correct horse" });
    assert.equal(blocked.status, 429);
    assert.equal(code(blocked), "TOO_MANY_ATTEMPTS");
    assert.equal(blocked.cookie, undefined);
  });

  test("successful logins do not count toward the limit", async () => {
    for (let i = 0; i < 12; i += 1) {
      assert.equal((await api("POST", "/api/auth/login", { email: "tareq@example.com", password: "correct horse" })).status, 200);
    }
  });

  test("only a hash of the session token is stored", async () => {
    const res = await api("POST", "/api/auth/login", { email: "tareq@example.com", password: "correct horse" });
    const session = await Session.findOne();
    assert.notEqual(session.tokenHash, res.cookie);
    assert.match(session.tokenHash, /^[a-f0-9]{64}$/);
  });
});

describe("POST /api/auth/logout and GET /api/auth/me", () => {
  test("logout destroys the session so the cookie stops working", async () => {
    const { cookie } = await api("POST", "/api/auth/register", signup());
    const res = await api("POST", "/api/auth/logout", undefined, { cookie });
    assert.equal(res.status, 200);
    assert.match(res.setCookie, new RegExp(`${COOKIE_NAME}=;`));
    assert.equal(await Session.countDocuments(), 0);
    const me = await api("GET", "/api/auth/me", undefined, { cookie });
    assert.equal(me.status, 401);
    assert.equal(code(me), "AUTH_REQUIRED");
  });

  test("logout without a session still succeeds", async () => {
    assert.equal((await api("POST", "/api/auth/logout")).status, 200);
  });

  test("me rejects missing, made-up and expired sessions", async () => {
    assert.equal((await api("GET", "/api/auth/me")).status, 401);
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie: "A".repeat(43) })).status, 401);
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie: "not a token" })).status, 401);

    const { cookie } = await api("POST", "/api/auth/register", signup());
    await Session.updateMany({}, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie })).status, 401);
  });

  test("a deleted user's session stops working", async () => {
    const { cookie } = await api("POST", "/api/auth/register", signup());
    await User.deleteMany({});
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie })).status, 401);
  });
});

describe("createAdmin script", () => {
  test("creates an admin who can log in, and promotes an existing account", async () => {
    assert.equal(await createAdmin({ name: "Site Admin", email: "Admin@Example.com", password: "admin-password" }), "created");
    const res = await api("POST", "/api/auth/login", { email: "admin@example.com", password: "admin-password" });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.user.role, "admin");
    assert.equal(res.body.data.redirectTo, "/dashboard/admin");

    await api("POST", "/api/auth/register", signup({ role: "vendor" }));
    assert.equal(await createAdmin({ name: "Tareq Sujat", email: "tareq@example.com", password: "new-admin-password" }), "updated");
    const promoted = await User.findOne({ email: "tareq@example.com" });
    assert.equal(promoted.role, "admin");
    assert.equal(promoted.status, "active");
  });

  test("promoting an account logs out its existing sessions", async () => {
    const { cookie } = await api("POST", "/api/auth/register", signup({ role: "coordinator", coordinatorType: "orphanage" }));
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie })).status, 200);
    await createAdmin({ name: "Tareq Sujat", email: "tareq@example.com", password: "new-admin-password" });
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie })).status, 401);
    assert.equal((await User.findOne({ email: "tareq@example.com" })).coordinatorType, null);
  });

  test("old sessions stop working even if deleting them fails", async () => {
    const { cookie } = await api("POST", "/api/auth/register", signup());
    const original = Session.deleteMany;
    Session.deleteMany = async () => { throw new Error("database unavailable"); };
    try {
      await assert.rejects(createAdmin({ name: "Tareq Sujat", email: "tareq@example.com", password: "new-admin-password" }), /database unavailable/);
    } finally {
      Session.deleteMany = original;
    }
    assert.equal(await Session.countDocuments(), 1, "the session document is still there");
    const me = await api("GET", "/api/auth/me", undefined, { cookie });
    assert.equal(me.status, 401, "but it no longer logs anyone in");
  });

  test("a login that checked the old password before a reset gets an unusable session", async () => {
    await api("POST", "/api/auth/register", signup());
    // What login holds after checking the password, just before it creates the session.
    const checked = await User.findOne({ email: "tareq@example.com" });
    await createAdmin({ name: "Tareq Sujat", email: "tareq@example.com", password: "new-admin-password" });

    const { startSession } = require("../middleware/session");
    let token;
    await startSession({ cookie: (name, value) => { token = value; } }, checked);
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie: token })).status, 401);

    const fresh = await api("POST", "/api/auth/login", { email: "tareq@example.com", password: "new-admin-password" });
    assert.equal((await api("GET", "/api/auth/me", undefined, { cookie: fresh.cookie })).status, 200, "new logins work");
  });

  test("refuses a short password", async () => {
    await assert.rejects(createAdmin({ name: "Site Admin", email: "admin@example.com", password: "short" }), /ADMIN_PASSWORD/);
    assert.equal(await User.countDocuments(), 0);
  });
});

describe("CORS for the React app", () => {
  test("the configured client origin may call /api with cookies; other origins may not", async () => {
    const preflight = (origin) => api("OPTIONS", "/api/auth/login", undefined, {
      headers: { Origin: origin, "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type" }
    });
    const allowed = await preflight("http://localhost:5173");
    assert.equal(allowed.headers.get("access-control-allow-origin"), "http://localhost:5173");
    assert.equal(allowed.headers.get("access-control-allow-credentials"), "true");

    const other = await preflight("https://evil.example");
    assert.equal(other.headers.get("access-control-allow-origin"), null);
  });
});
