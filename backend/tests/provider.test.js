const { test, before, after, beforeEach, afterEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const { IDS, buildSeedData, seedProvider, SEED_PASSWORD } = require("../scripts/seedProvider");
const Provider = require("../models/Provider");
const User = require("../models/User");
const Session = require("../models/Session");
const { COOKIE_NAME } = require("../middleware/session");
const { helpers } = require("../controllers/providerController");
const { clearLocationCache } = require("../controllers/providerSearchController");

const realFetch = globalThis.fetch;
let mongod;
let server;
let base;

const str = (obj) => Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, String(v)]));
const PR = str(IDS.providers);
const PK = str(IDS.packages);
const NT = str(IDS.notifications);
const MISSING_ID = "0123456789abcdef01234567";
const CoordinatorCredential = require("../models/CoordinatorCredential");
const Notification = require("../models/Notification");
const VerificationLog = require("../models/VerificationLog");
const { createAdmin } = require("../scripts/createAdmin");

// Calendar dates relative to today, matching the seed (Grand Hall blackout = +10, Shahi Dawat = +14).
const day = (n) => helpers.addDays(helpers.todayString(), n);

// cookie: send this login session cookie (from POST /api/auth/login or /register).
async function api(method, path, body, { headers = {}, raw, cookie } = {}) {
  const hasBody = body !== undefined || raw !== undefined;
  const res = await realFetch(base + path, {
    method,
    headers: {
      ...(hasBody ? { "Content-Type": "application/json" } : {}),
      ...(cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}),
      ...headers
    },
    body: raw !== undefined ? raw : hasBody ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  const match = new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie") || "");
  return { status: res.status, body: json, contentType: res.headers.get("content-type") || "", cookie: match ? match[1] : undefined };
}

// Login sessions, made once in before(). Seeded vendor accounts own the provider with the same key.
const COOKIES = {}; // GRAND_HALL, SPICE_GARDEN, SHAHI_DAWAT, ELYSIAN, admin, host
const OWNER_COOKIE = {}; // provider id -> its owner's cookie (seeded and test-created providers)
const as = (who) => (method, path, body, options = {}) => api(method, path, body, { ...options, cookie: COOKIES[who] });

// Calls a provider route as the vendor who owns the provider in the path. For an unknown id
// (e.g. MISSING_ID) it logs in as the Grand Hall vendor, so the route can answer 400/404.
function ownerApi(method, path, body, options = {}) {
  const id = (/^\/api\/providers\/([^/?]+)/.exec(path) || [])[1];
  return api(method, path, body, { ...options, cookie: OWNER_COOKIE[id] || COOKIES.GRAND_HALL });
}

async function login(email, password = SEED_PASSWORD) {
  const res = await api("POST", "/api/auth/login", { email, password });
  assert.equal(res.status, 200, `login as ${email}`);
  return res.cookie;
}

// A new vendor account (logged in). Returns its session cookie.
let vendorCount = 0;
async function registerVendor(role = "vendor") {
  vendorCount += 1;
  const res = await api("POST", "/api/auth/register", {
    name: `Test ${role} ${vendorCount}`,
    email: `test.${role}.${vendorCount}@example.com`,
    password: "correct horse",
    confirmPassword: "correct horse",
    role,
    ...(role === "coordinator" ? { coordinatorType: "orphanage" } : {})
  });
  assert.equal(res.status, 201);
  return res.cookie;
}

// The admin is a real account made like `npm run create-admin` and logged in with a session cookie.
const admin = (method, path, body, options = {}) => as("admin")(method, path, body, options);
// Creates a provider as a brand-new vendor account. The result carries that vendor's `cookie`.
async function newProvider(overrides = {}, cookie) {
  cookie = cookie || await registerVendor();
  const res = await api("POST", "/api/providers", { name: "Test Decor Hall", category: "venue", email: "test.hall@example.com", ...overrides }, { cookie });
  if (res.status === 201) OWNER_COOKIE[res.body.data._id] = cookie;
  return { ...res, cookie };
}

// Any server-side fetch that a test has not explicitly mocked fails loudly: tests never use the network.
function blockNetwork() {
  globalThis.fetch = async (url) => {
    throw new Error(`Network access is disabled in tests (tried ${url}).`);
  };
}

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_provider_test" });
  await Promise.all([User.syncIndexes(), Session.syncIndexes(), Provider.syncIndexes()]);
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;

  // Log in once. Seeded users keep their ids across reseeds, so these sessions stay valid.
  await seedProvider({ log: () => {} });
  for (const [key, id] of Object.entries(IDS.providers)) {
    const { email } = buildSeedData().providers.find((p) => String(p._id) === String(id));
    COOKIES[key] = await login(email);
    OWNER_COOKIE[String(id)] = COOKIES[key];
  }
  await createAdmin({ name: "Site Admin", email: "site.admin@example.com", password: "admin password" });
  ADMIN_USER.id = (await User.findOne({ email: "site.admin@example.com" }))._id;
  COOKIES.admin = await login("site.admin@example.com", "admin password");
  COOKIES.host = await registerVendor("host");
  KEEP_USERS.push(ADMIN_USER.id, (await User.findOne({ role: "host" }))._id);
});

// Cloudinary is never called: upload_stream and destroy are replaced in beforeEach and record
// their calls in `cloud`. Downloads go through fetch, which blockNetwork() or a test replaces.
const { v2: cloudinary } = require("cloudinary");
const realUploader = { ...cloudinary.uploader };
const CLOUD_KEYS = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];
const savedCloudEnv = Object.fromEntries(CLOUD_KEYS.map((key) => [key, process.env[key]]));
const cloud = { uploads: [], destroyed: [] };
function stubCloudinary() {
  cloud.uploads = [];
  cloud.destroyed = [];
  for (const key of CLOUD_KEYS) process.env[key] = "test";
  cloudinary.uploader.upload_stream = (options, callback) => ({
    end() {
      cloud.uploads.push(options);
      const prefix = options.folder.startsWith("utshob/credentials") ? "f" : "p";
      const publicId = `${options.folder}/${prefix}${cloud.uploads.length}`;
      setImmediate(() => callback(null, { secure_url: `https://res.cloudinary.com/demo/${publicId}`, public_id: publicId }));
    }
  });
  cloudinary.uploader.destroy = async (publicId, options) => { cloud.destroyed.push({ publicId, options }); };
}

// Small files that start with each type's real first bytes.
const fileOf = (head, size = 200) => Buffer.concat([Buffer.from(head), Buffer.alloc(size)]);
const JPG = fileOf([0xff, 0xd8, 0xff, 0xe0]);
const PNG = fileOf([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PDF = fileOf([...Buffer.from("%PDF-1.7\n")]);
const WEBP = fileOf([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]);
const GIF = fileOf([...Buffer.from("GIF89a")]);
const EXE = fileOf([...Buffer.from("MZ"), 0x90, 0x00]); // a Windows program

// Sends text fields and one file as multipart/form-data, as the browser's FormData does.
async function sendForm(path, { fields = {}, field, bytes, type, name, cookie }) {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) if (value !== undefined) form.append(key, value);
  if (bytes) form.append(field, new Blob([bytes], { type }), name);
  const res = await realFetch(`${base}${path}`, {
    method: "POST",
    body: form,
    headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {}
  });
  return { status: res.status, body: await res.json() };
}

// Uploads a credential document as the provider's owner (or `cookie`; null = logged out).
function uploadDocument(id, type, bytes, { cookie = OWNER_COOKIE[id] || COOKIES.GRAND_HALL, type: mime = "application/pdf", name = "document.pdf" } = {}) {
  return sendForm(`/api/providers/${id}/documents`, { fields: { type }, field: "file", bytes, type: mime, name, cookie });
}

const ADMIN_USER = { id: null }; // set in before()
const KEEP_USERS = Object.values(IDS.users);

after(async () => {
  globalThis.fetch = realFetch;
  Object.assign(cloudinary.uploader, realUploader);
  for (const key of CLOUD_KEYS) {
    if (savedCloudEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedCloudEnv[key];
  }
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

beforeEach(async () => {
  blockNetwork();
  stubCloudinary();
  clearLocationCache();
  await Promise.all([Provider.deleteMany({}), CoordinatorCredential.deleteMany({}), Notification.deleteMany({}), VerificationLog.deleteMany({})]);
  // Vendor accounts a test registered go too; the seeded ones, the admin and the host stay logged in.
  await User.deleteMany({ _id: { $nin: KEEP_USERS } });
  await seedProvider({ log: () => {} });
  // The seed leaves existing accounts alone, so put the seeded vendors' statuses back (#20 changes them).
  await Promise.all(buildSeedData().users.map((u) => User.updateOne({ _id: u._id }, { $set: { status: u.status } })));
});

describe("seed script", () => {
  test("is idempotent and reset restores only seeded providers", async () => {
    assert.equal(await Provider.countDocuments(), 4);
    await seedProvider({ log: () => {} });
    assert.equal(await Provider.countDocuments(), 4);

    const created = await newProvider();
    assert.equal(created.status, 201);
    await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/approve`);
    await ownerApi("POST", `/api/providers/${PR.GRAND_HALL}/packages`, { name: "Extra", pricingType: "flat", price: 1000, inclusions: ["Hall"] });

    await seedProvider({ reset: true, log: () => {} });
    const elysian = await Provider.findById(PR.ELYSIAN);
    assert.equal(elysian.credential.status, "pending");
    assert.equal((await Provider.findById(PR.GRAND_HALL)).packages.length, 2);
    assert.ok(await Provider.findById(created.body.data._id), "providers created through the API must survive a reset");
  });

  test("seeds the four providers with the expected categories and statuses", async () => {
    const res = await as("admin")("GET", "/api/providers");
    const byName = Object.fromEntries(res.body.data.map((p) => [p.name, p]));
    assert.equal(byName["Grand Hall"].category, "venue");
    assert.equal(byName["Spice Garden"].category, "restaurant");
    assert.equal(byName["Shahi Dawat"].category, "caterer");
    assert.equal(byName.Elysian.category, "event_planner");
    assert.equal(byName.Elysian.credential.status, "pending");
    assert.equal(byName["Grand Hall"].credential.status, "approved");
  });

  test("gives every seeded provider a vendor owner whose account status matches the credential", async () => {
    for (const [key, id] of Object.entries(IDS.providers)) {
      const provider = await Provider.findById(id);
      const owner = await User.findById(provider.owner);
      assert.equal(String(owner._id), String(IDS.users[key]));
      assert.equal(owner.role, "vendor");
      assert.equal(owner.email, provider.email);
      assert.equal(owner.status, provider.credential.status === "approved" ? "active" : "pending");
    }
  });
});

describe("profiles", () => {
  test("POST /api/providers creates a provider with default shifts and a welcome notification", async () => {
    const res = await newProvider({ location: { area: "Uttara", city: "Dhaka", lat: 23.87, lon: 90.39 }, capacity: { minGuests: 10, maxGuests: 200 } });
    assert.equal(res.status, 201);
    assert.equal(res.body.data.credential.status, "not_submitted");
    assert.equal(res.body.data.shifts.length, 3);
    assert.equal(res.body.data.capacity.maxGuests, 200);
    assert.equal(res.body.data.unreadNotifications, 1);
    assert.equal(res.body.data.notifications, undefined);
  });

  test("POST /api/providers validates input and rejects a taken email", async () => {
    assert.equal((await newProvider({ name: undefined })).status, 400);
    assert.equal((await newProvider({ category: "florist" })).status, 400);
    assert.equal((await newProvider({ email: "not-an-email" })).status, 400);
    assert.equal((await newProvider({ location: { lat: 200 } })).status, 400);
    assert.equal((await newProvider({ capacity: { minGuests: 50, maxGuests: 10 } })).status, 400);
    assert.equal((await newProvider({ category: "caterer", outsideCatering: { allowed: true } })).status, 400);
    assert.equal((await api("POST", "/api/providers", undefined, { raw: "{\"name\":" })).body.error.code, "MALFORMED_JSON");

    const taken = await newProvider({ email: "BOOKINGS@grandhall.example.com" });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.error.code, "PROVIDER_EMAIL_TAKEN");
  });

  test("GET /api/providers lists and filters", async () => {
    const all = await as("admin")("GET", "/api/providers");
    assert.equal(all.status, 200);
    assert.equal(all.body.count, 4);

    const venues = await api("GET", "/api/providers?category=venue");
    assert.deepEqual(venues.body.data.map((p) => p.name), ["Grand Hall"]);
    const pending = await as("admin")("GET", "/api/providers?credentialStatus=pending");
    assert.deepEqual(pending.body.data.map((p) => p.name), ["Elysian"]);
    assert.equal((await as("admin")("GET", "/api/providers?city=dhaka")).body.count, 4);

    assert.equal((await api("GET", "/api/providers?category=florist")).status, 400);
    assert.equal((await api("GET", "/api/providers?credentialStatus=maybe")).status, 400);
    assert.equal((await api("GET", "/api/providers?active=yes")).status, 400);
  });

  test("GET /api/providers/:id returns the profile, 400 for a bad id, 404 when missing", async () => {
    const ok = await ownerApi("GET", `/api/providers/${PR.GRAND_HALL}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.name, "Grand Hall");
    assert.equal(ok.body.data.unreadNotifications, 1);
    assert.equal((await api("GET", "/api/providers/abc%20def!")).status, 400);
    // "abc" could be a profile's slug (/vendors/<slug>), so an unknown one is "not found".
    assert.equal((await api("GET", "/api/providers/abc")).status, 404);
    const missing = await api("GET", `/api/providers/${MISSING_ID}`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "PROVIDER_NOT_FOUND");
  });

  test("PUT /api/providers/:id updates allowed fields only", async () => {
    const ok = await ownerApi("PUT", `/api/providers/${PR.GRAND_HALL}`, {
      name: "Grand Hall Gulshan",
      location: { area: "Gulshan 2" },
      outsideCatering: { fee: 20000 }
    });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.name, "Grand Hall Gulshan");
    assert.equal(ok.body.data.location.area, "Gulshan 2");
    assert.equal(ok.body.data.location.city, "Dhaka", "unchanged location fields are kept");
    assert.equal(ok.body.data.outsideCatering.allowed, true);
    assert.equal(ok.body.data.outsideCatering.fee, 20000);

    assert.equal((await ownerApi("PUT", `/api/providers/${PR.GRAND_HALL}`, {})).status, 400);
    assert.equal((await ownerApi("PUT", `/api/providers/${PR.GRAND_HALL}`, { capacity: { maxGuests: 5 } })).status, 400);
    assert.equal((await ownerApi("PUT", `/api/providers/${PR.GRAND_HALL}`, { credential: { status: "approved" } })).status, 400);
    assert.equal((await ownerApi("PUT", `/api/providers/${PR.GRAND_HALL}`, { favouriteColour: "blue" })).status, 400);
    assert.equal((await ownerApi("PUT", `/api/providers/${PR.SHAHI_DAWAT}`, { outsideCatering: { allowed: true } })).status, 400);
    assert.equal((await ownerApi("PUT", `/api/providers/${MISSING_ID}`, { name: "Nobody" })).status, 404);

    const taken = await ownerApi("PUT", `/api/providers/${PR.GRAND_HALL}`, { email: "events@spicegarden.example.com" });
    assert.equal(taken.status, 409);
    assert.equal(taken.body.error.code, "PROVIDER_EMAIL_TAKEN");
  });
});

describe("vendor accounts and ownership (#16)", () => {
  const profile = { name: "Rose Garden Caterers", category: "caterer" };

  test("POST /api/providers: logged-in vendors only, one profile per account, owner from the session", async () => {
    const anonymous = await api("POST", "/api/providers", profile);
    assert.equal(anonymous.status, 401);
    assert.equal(anonymous.body.error.code, "AUTH_REQUIRED");
    assert.equal((await as("host")("POST", "/api/providers", profile)).status, 403);
    assert.equal((await as("admin")("POST", "/api/providers", profile)).status, 403);

    const cookie = await registerVendor();
    const me = await api("GET", "/api/auth/me", undefined, { cookie });
    // owner, credential and photos in the body are ignored: a vendor never sets them.
    const created = await newProvider({
      ...profile,
      email: undefined,
      owner: String(IDS.users.GRAND_HALL),
      credential: { status: "approved" },
      photos: [{ url: "https://example.com/x.jpg", publicId: "x" }]
    }, cookie);
    assert.equal(created.status, 201);
    assert.equal(created.body.data.owner, me.body.data.user._id);
    assert.equal(created.body.data.email, me.body.data.user.email, "contact email defaults to the login email");
    assert.equal(created.body.data.credential.status, "not_submitted");
    assert.deepEqual(created.body.data.photos, []);

    const second = await newProvider({ ...profile, email: "second@example.com" }, cookie);
    assert.equal(second.status, 409);
    assert.equal(second.body.error.code, "PROFILE_EXISTS");
    const seeded = await as("GRAND_HALL")("POST", "/api/providers", { ...profile, email: "another@example.com" });
    assert.equal(seeded.body.error.code, "PROFILE_EXISTS");
  });

  test("GET /api/providers/me returns the vendor's own profile", async () => {
    assert.equal((await api("GET", "/api/providers/me")).status, 401);
    assert.equal((await as("host")("GET", "/api/providers/me")).status, 403);
    const none = await api("GET", "/api/providers/me", undefined, { cookie: await registerVendor() });
    assert.equal(none.status, 404);
    assert.equal(none.body.error.code, "PROFILE_NOT_FOUND");

    const mine = await as("ELYSIAN")("GET", "/api/providers/me");
    assert.equal(mine.status, 200);
    assert.equal(mine.body.data._id, PR.ELYSIAN);
    assert.equal(mine.body.data.credential.documents.length, 2, "the owner sees their own documents");
  });

  test("two vendor accounts: only the owner changes a profile and everything under it", async () => {
    const otherVendor = as("SPICE_GARDEN");
    const gh = `/api/providers/${PR.GRAND_HALL}`;
    const writes = [
      ["PUT", gh, { name: "Hijacked" }],
      ["POST", `${gh}/documents`, { type: "other" }],
      ["POST", `${gh}/documents/submit`],
      ["POST", `${gh}/packages`, { name: "Hijack", pricingType: "flat", price: 1 }],
      ["PUT", `${gh}/packages/${PK.GH_GOLD}`, { price: 1 }],
      ["DELETE", `${gh}/packages/${PK.GH_GOLD}`],
      ["PUT", `${gh}/capacity`, { maxGuests: 900 }],
      ["POST", `${gh}/availability/blackout-dates`, { date: day(50) }],
      ["DELETE", `${gh}/availability/blackout-dates/${day(10)}`],
      ["PUT", `${gh}/availability/shifts/evening`, { isAvailable: false }],
      ["GET", `${gh}/notifications`],
      ["PUT", `${gh}/notifications`, { all: true }]
    ];
    for (const [method, path, body] of writes) {
      const label = `${method} ${path}`;
      assert.equal((await api(method, path, body)).status, 401, `anonymous ${label}`);
      assert.equal((await as("host")(method, path, body)).status, 403, `host ${label}`);
      assert.equal((await as("admin")(method, path, body)).status, 403, `admin ${label}`);
      const denied = await otherVendor(method, path, body);
      assert.equal(denied.status, 403, `other vendor ${label}`);
      assert.equal(denied.body.error.code, "NOT_PROVIDER_OWNER");
    }
    const unchanged = await Provider.findById(PR.GRAND_HALL);
    assert.equal(unchanged.name, "Grand Hall");
    assert.equal(unchanged.packages.length, 2);
    assert.equal(unchanged.blackoutDates.length, 1);

    assert.equal((await as("GRAND_HALL")("PUT", gh, { name: "Grand Hall Gulshan" })).status, 200, "the owner can");
  });

  test("hosts and visitors see approved profiles only; the owner and admins see everything", async () => {
    const elysian = `/api/providers/${PR.ELYSIAN}`; // credential pending
    for (const path of [elysian, `${elysian}/packages`, `${elysian}/capacity`, `${elysian}/availability`]) {
      assert.equal((await api("GET", path)).status, 404, `anonymous ${path}`);
      assert.equal((await as("host")("GET", path)).status, 404, `host ${path}`);
      assert.equal((await as("GRAND_HALL")("GET", path)).status, 404, `another vendor ${path}`);
      assert.equal((await as("ELYSIAN")("GET", path)).status, 200, `owner ${path}`);
      assert.equal((await as("admin")("GET", path)).status, 200, `admin ${path}`);
    }
    const check = await api("POST", `${elysian}/capacity/check`, { date: day(5), guestCount: 100 });
    assert.equal(check.status, 404);

    const list = await api("GET", "/api/providers");
    assert.ok(list.body.data.every((p) => p.credential.status === "approved"));
    assert.ok(!list.body.data.some((p) => p.name === "Elysian"));
    assert.equal((await as("host")("GET", "/api/providers?credentialStatus=pending")).status, 403);

    // Public view: no documents, review notes, notification counts or owner id.
    const pub = await as("host")("GET", `/api/providers/${PR.GRAND_HALL}`);
    assert.equal(pub.status, 200);
    assert.deepEqual(pub.body.data.credential, { status: "approved" });
    assert.equal(pub.body.data.unreadNotifications, undefined);
    assert.equal(pub.body.data.owner, undefined);
    const full = await as("admin")("GET", `/api/providers/${PR.GRAND_HALL}`);
    assert.equal(full.body.data.credential.documents.length, 1);
  });

  test("editing the profile keeps the approval; vendors cannot change it", async () => {
    const res = await as("GRAND_HALL")("PUT", `/api/providers/${PR.GRAND_HALL}`, {
      name: "Grand Hall Gulshan",
      description: "Renovated in 2026.",
      location: { address: "Road 91, Gulshan 2, Dhaka", lat: 23.793, lon: 90.408 }
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.credential.status, "approved");
    assert.deepEqual(
      [res.body.data.location.address, res.body.data.location.lat, res.body.data.location.lon],
      ["Road 91, Gulshan 2, Dhaka", 23.793, 90.408]
    );
    for (const body of [{ credential: { status: "approved" } }, { owner: String(IDS.users.ELYSIAN) }, { photos: [] }]) {
      assert.equal((await as("ELYSIAN")("PUT", `/api/providers/${PR.ELYSIAN}`, body)).status, 400);
    }
    const elysian = await Provider.findById(PR.ELYSIAN);
    assert.equal(elysian.credential.status, "pending");
    assert.equal(String(elysian.owner), String(IDS.users.ELYSIAN));
    assert.equal((await User.findById(IDS.users.GRAND_HALL)).status, "active");
  });
});

describe("profile photos (#16)", () => {

  const upload = (id, bytes, { cookie = OWNER_COOKIE[id], field = "photo", type = "image/jpeg", name = "photo.jpg" } = {}) =>
    sendForm(`/api/providers/${id}/photos`, { field, bytes, type, name, cookie });

  test("the owner adds JPG photos (max 6) and they show on the public profile", async () => {
    const first = await upload(PR.GRAND_HALL, JPG);
    assert.equal(first.status, 201);
    assert.equal(first.body.data.length, 1);
    assert.match(first.body.data[0].url, /^https:\/\/res\.cloudinary\.com\//);
    assert.ok(first.body.data[0].publicId && first.body.data[0]._id);
    assert.equal(cloud.uploads[0].folder, `utshob/vendors/${PR.GRAND_HALL}`);

    for (let i = 2; i <= 6; i++) assert.equal((await upload(PR.GRAND_HALL, JPG)).status, 201);
    const seventh = await upload(PR.GRAND_HALL, JPG);
    assert.equal(seventh.status, 409);
    assert.equal(seventh.body.error.code, "TOO_MANY_PHOTOS");
    assert.equal(cloud.uploads.length, 6, "a full profile never sends the 7th file to Cloudinary");

    const pub = await api("GET", `/api/providers/${PR.GRAND_HALL}`);
    assert.equal(pub.body.data.photos.length, 6);
  });

  test("simultaneous uploads cannot go past 6 photos", async () => {
    for (let i = 0; i < 5; i++) await upload(PR.GRAND_HALL, JPG);
    const results = await Promise.all([upload(PR.GRAND_HALL, JPG), upload(PR.GRAND_HALL, JPG)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    assert.equal((await Provider.findById(PR.GRAND_HALL)).photos.length, 6);
    // The loser is refused before uploading, or (if both got past the first check) its file is deleted.
    assert.equal(cloud.destroyed.length, cloud.uploads.length - 6, "every upload that was not kept is removed from Cloudinary");
  });

  test("only the owner, and only JPG/PNG/WebP up to 2 MB", async () => {
    assert.equal((await upload(PR.GRAND_HALL, JPG, { cookie: null })).status, 401);
    assert.equal((await upload(PR.GRAND_HALL, JPG, { cookie: COOKIES.host })).status, 403);
    const other = await upload(PR.GRAND_HALL, JPG, { cookie: COOKIES.SPICE_GARDEN });
    assert.equal(other.status, 403);
    assert.equal(other.body.error.code, "NOT_PROVIDER_OWNER");

    assert.equal((await upload(PR.GRAND_HALL, null)).body.error.code, "FILE_REQUIRED");
    const gif = await upload(PR.GRAND_HALL, GIF, { type: "image/gif", name: "a.gif" });
    assert.equal(gif.status, 400);
    assert.equal(gif.body.error.code, "FILE_TYPE_NOT_ALLOWED");
    const renamed = await upload(PR.GRAND_HALL, Buffer.from("not really an image at all"));
    assert.equal(renamed.body.error.code, "FILE_TYPE_NOT_ALLOWED");
    const big = await upload(PR.GRAND_HALL, Buffer.concat([JPG, Buffer.alloc(2 * 1024 * 1024)]));
    assert.equal(big.status, 413);
    assert.equal(big.body.error.code, "FILE_TOO_LARGE");
    assert.equal((await upload(PR.GRAND_HALL, JPG, { field: "image" })).body.error.code, "INVALID_UPLOAD");
    assert.equal(cloud.uploads.length, 0);
    assert.equal((await Provider.findById(PR.GRAND_HALL)).photos.length, 0);
  });

  test("without the Cloudinary keys uploads answer 503", async () => {
    delete process.env.CLOUDINARY_API_KEY;
    const res = await upload(PR.GRAND_HALL, JPG);
    assert.equal(res.status, 503);
    assert.equal(res.body.error.code, "UPLOAD_UNAVAILABLE");
  });

  test("DELETE removes a photo from the profile and from Cloudinary; owner only", async () => {
    const added = (await upload(PR.GRAND_HALL, JPG)).body.data[0];
    const path = `/api/providers/${PR.GRAND_HALL}/photos/${added._id}`;
    assert.equal((await api("DELETE", path)).status, 401);
    assert.equal((await as("SPICE_GARDEN")("DELETE", path)).status, 403);

    const ok = await ownerApi("DELETE", path);
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data, []);
    assert.deepEqual(cloud.destroyed.map((d) => d.publicId), [added.publicId]);
    const again = await ownerApi("DELETE", path);
    assert.equal(again.status, 404);
    assert.equal(again.body.error.code, "PHOTO_NOT_FOUND");
    assert.equal((await ownerApi("DELETE", `/api/providers/${PR.GRAND_HALL}/photos/abc`)).status, 400);
  });

  test("adding and removing photos keeps the approval", async () => {
    const added = (await upload(PR.GRAND_HALL, JPG)).body.data[0];
    await ownerApi("DELETE", `/api/providers/${PR.GRAND_HALL}/photos/${added._id}`);
    assert.equal((await Provider.findById(PR.GRAND_HALL)).credential.status, "approved");
  });
});

describe("credential documents (#19)", () => {
  const docs = (id) => `/api/providers/${id}/documents`;
  const submit = (id, cookie = OWNER_COOKIE[id]) => api("POST", `${docs(id)}/submit`, undefined, { cookie });
  // Answers Cloudinary's signed download with these bytes, and records the links it was asked for.
  function serveFiles(bytes = PDF) {
    const asked = [];
    globalThis.fetch = async (url) => {
      asked.push(String(url));
      return new Response(bytes, { status: 200, headers: { "content-length": String(bytes.length) } });
    };
    return asked;
  }
  // Fails if anything in a response looks like a storage link or id.
  function assertNoLinks(body) {
    const text = JSON.stringify(body);
    assert.ok(!/cloudinary|res\.cloudinary|files\.example\.com|"url"|"publicId"/.test(text), `leaked a link in ${text.slice(0, 200)}`);
  }

  test("the owner uploads the three required documents privately, then submits for review", async () => {
    const created = await newProvider();
    const id = created.body.data._id;
    const userBefore = await User.findById(created.body.data.owner);

    for (const type of ["trade_license", "tax_certificate"]) {
      const res = await uploadDocument(id, type, PDF);
      assert.equal(res.status, 201);
      assertNoLinks(res.body);
    }
    assert.equal(cloud.uploads.length, 2);
    assert.deepEqual(cloud.uploads[0], { folder: `utshob/credentials/${id}`, resource_type: "raw", overwrite: false, type: "authenticated" });

    const early = await submit(id);
    assert.equal(early.status, 409);
    assert.equal(early.body.error.code, "MISSING_DOCUMENTS");
    assert.match(early.body.error.message, /food_safety_license/);

    const last = await uploadDocument(id, "food_safety_license", JPG, { name: "C:\\fakepath\\health.jpg", type: "image/jpeg" });
    assert.equal(last.body.data.status, "not_submitted", "uploading alone does not submit");
    assert.deepEqual(last.body.data.missingDocuments, []);
    const health = last.body.data.documents.find((d) => d.type === "food_safety_license");
    assert.equal(health.fileName, "health.jpg");
    assert.equal(health.mimeType, "image/jpeg");
    assert.equal(health.fileUrl, `/api/providers/${id}/documents/${health._id}/file`);

    const res = await submit(id);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "pending");
    assert.ok(res.body.data.submittedAt);
    assertNoLinks(res.body);
    assert.equal((await submit(id)).body.error.code, "CREDENTIAL_ALREADY_PENDING");
    const notes = await ownerApi("GET", `/api/providers/${id}/notifications`);
    assert.ok(notes.body.data.some((n) => n.title === "Documents submitted"));

    const userAfter = await User.findById(created.body.data.owner);
    assert.equal(userBefore.status, "pending");
    assert.equal(userAfter.status, "pending", "submitting keeps the account pending; only an admin makes it active");
    assertNoLinks((await api("GET", "/api/providers/me", undefined, { cookie: created.cookie })).body);
    assertNoLinks((await admin("GET", `/api/admin/credentials/${id}`)).body);
  });

  test("only the owner uploads or submits: logged out 401, host and other vendor 403", async () => {
    for (const cookie of [null, COOKIES.host, COOKIES.SPICE_GARDEN, COOKIES.admin]) {
      const res = await uploadDocument(PR.ELYSIAN, "tax_certificate", PDF, { cookie });
      assert.equal(res.status, cookie ? 403 : 401);
      assert.equal((await submit(PR.ELYSIAN, cookie)).status, cookie ? 403 : 401);
    }
    assert.equal(cloud.uploads.length, 0);
  });

  test("checks the type from the file's content and the 4 MB limit on the server", async () => {
    const send = (bytes, options) => uploadDocument(PR.ELYSIAN, "tax_certificate", bytes, options);
    const exe = await send(EXE, { name: "tax.pdf", type: "application/pdf" });
    assert.equal(exe.status, 400);
    assert.equal(exe.body.error.code, "FILE_TYPE_NOT_ALLOWED", "a Windows program renamed .pdf is refused");
    assert.equal((await send(WEBP, { name: "tax.webp", type: "image/webp" })).body.error.code, "FILE_TYPE_NOT_ALLOWED");

    const tooBig = await send(Buffer.concat([PDF, Buffer.alloc(4 * 1024 * 1024)]));
    assert.equal(tooBig.status, 413);
    assert.equal(tooBig.body.error.code, "FILE_TOO_LARGE");
    assert.equal((await send(Buffer.concat([PDF, Buffer.alloc(4 * 1024 * 1024 - PDF.length)]))).status, 201, "exactly 4 MB is fine");

    assert.equal((await send(null)).body.error.code, "FILE_REQUIRED");
    assert.equal((await uploadDocument(PR.ELYSIAN, "selfie", PDF)).status, 400);
    assert.equal((await uploadDocument(PR.ELYSIAN, undefined, PDF)).status, 400);
    assert.equal((await uploadDocument(MISSING_ID, "tax_certificate", PDF, { cookie: COOKIES.ELYSIAN })).status, 404);
    assert.equal(cloud.uploads.length, 1);
  });

  test("replacing a document deletes the old file and keeps one per type", async () => {
    const first = (await uploadDocument(PR.ELYSIAN, "tax_certificate", PDF)).body.data.documents.find((d) => d.type === "tax_certificate");
    const oldPublicId = (await Provider.findById(PR.ELYSIAN)).credential.documents.id(first._id).publicId;
    const replaced = await uploadDocument(PR.ELYSIAN, "tax_certificate", PNG, { name: "tax-v2.png", type: "image/png" });
    assert.equal(replaced.status, 200);
    assert.equal(replaced.body.message, "Document replaced.");
    const taxDocs = replaced.body.data.documents.filter((d) => d.type === "tax_certificate");
    assert.equal(taxDocs.length, 1);
    assert.equal(taxDocs[0].fileName, "tax-v2.png");
    assert.deepEqual(cloud.destroyed, [{ publicId: oldPublicId, options: { resource_type: "raw", type: "authenticated" } }]);
  });

  test("changing a document after approval goes back to pending, and so does the account (#20)", async () => {
    const res = await uploadDocument(PR.GRAND_HALL, "trade_license", PDF);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, "pending");
    assert.equal(res.body.data.reviewedAt, null);
    assert.equal(res.body.data.reviewedBy, null);
    assert.equal((await User.findById(IDS.users.GRAND_HALL)).status, "pending", "User.status mirrors the credential; only an admin makes it active again");
    const notes = await ownerApi("GET", `/api/providers/${PR.GRAND_HALL}/notifications?unread=true`);
    assert.ok(notes.body.data.some((n) => n.title === "Documents changed"));
    assert.equal((await admin("POST", `/api/admin/credentials/${PR.GRAND_HALL}/approve`)).status, 200, "it is back in the review queue");
  });

  test("files open only for the owner and admins, streamed through the API with no link", async () => {
    const uploaded = (await uploadDocument(PR.ELYSIAN, "tax_certificate", PDF, { name: "tax.pdf" })).body.data.documents.find((d) => d.type === "tax_certificate");
    const asked = serveFiles(PDF);
    const open = (cookie) => realFetch(`${base}${uploaded.fileUrl}`, { headers: cookie ? { Cookie: `${COOKIE_NAME}=${cookie}` } : {} });

    assert.equal((await open(null)).status, 401);
    assert.equal((await open(COOKIES.host)).status, 403);
    assert.equal((await open(COOKIES.GRAND_HALL)).status, 403, "another vendor");
    assert.equal(asked.length, 0, "Cloudinary is only asked after the login check");

    for (const who of ["ELYSIAN", "admin"]) {
      const res = await open(COOKIES[who]);
      assert.equal(res.status, 200, who);
      assert.equal(res.headers.get("content-type"), "application/pdf");
      assert.equal(res.headers.get("cache-control"), "private, no-store");
      assert.equal(res.headers.get("x-content-type-options"), "nosniff");
      assert.match(res.headers.get("content-disposition"), /^inline; filename="tax\.pdf"/);
      assert.ok(Buffer.from(await res.arrayBuffer()).equals(PDF));
    }
    assert.equal(asked.length, 2);
    assert.match(asked[0], /^https:\/\/api\.cloudinary\.com\/v1_1\/test\/raw\/download\?.*type=authenticated/);
    assert.match(asked[0], /signature=/);

    // Older documents were only links: there is no private file to open.
    const legacy = (await Provider.findById(PR.ELYSIAN)).credential.documents.find((d) => d.type === "trade_license");
    const old = await as("ELYSIAN")("GET", `${docs(PR.ELYSIAN)}/${legacy._id}/file`);
    assert.equal(old.status, 404);
    assert.equal(old.body.error.code, "DOCUMENT_FILE_UNAVAILABLE");
    assertNoLinks(old.body);
    assert.equal((await as("ELYSIAN")("GET", `${docs(PR.ELYSIAN)}/${MISSING_ID}/file`)).body.error.code, "DOCUMENT_NOT_FOUND");
    assert.equal((await as("ELYSIAN")("GET", `${docs(PR.ELYSIAN)}/abc/file`)).status, 400);

    globalThis.fetch = async () => new Response("nope", { status: 404 });
    const down = await open(COOKIES.ELYSIAN);
    assert.equal(down.status, 502);
    assert.equal((await down.json()).error.code, "FILE_UNAVAILABLE");
  });

  test("a rejected vendor replaces a document and resubmits; a failed save removes the new file", async () => {
    await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/reject`, { reason: "The trade license photo is blurry." });
    assert.equal((await submit(PR.ELYSIAN)).body.error.code, "MISSING_DOCUMENTS");
    for (const type of ["trade_license", "tax_certificate", "food_safety_license"]) await uploadDocument(PR.ELYSIAN, type, PDF);
    const res = await submit(PR.ELYSIAN);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "pending");
    assert.equal(res.body.data.rejectionReason, "");

    // The admin approves while a replacement is being saved: the upload loses and its file is deleted.
    const original = Provider.prototype.save;
    let intercepted = false;
    Provider.prototype.save = async function (...args) {
      if (!intercepted) {
        intercepted = true;
        assert.equal((await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/approve`)).status, 200);
      }
      return original.apply(this, args);
    };
    try {
      const before = cloud.uploads.length;
      const raced = await uploadDocument(PR.ELYSIAN, "other", PDF);
      assert.equal(raced.status, 409);
      assert.equal(cloud.uploads.length, before + 1);
      assert.equal(cloud.destroyed.at(-1).publicId, `utshob/credentials/${PR.ELYSIAN}/f${before + 1}`);
      const saved = await Provider.findById(PR.ELYSIAN);
      assert.equal(saved.credential.status, "approved");
      assert.ok(!saved.credential.documents.some((d) => d.type === "other"));
    } finally { Provider.prototype.save = original; }
  });
});

describe("packages", () => {
  const base = (id) => `/api/providers/${id}/packages`;
  const valid = (extra = {}) => ({ name: "Test package", pricingType: "flat", price: 10, inclusions: ["Hall"], ...extra });

  test("GET: the owner and admins see every package; hosts and visitors see active ones only", async () => {
    await ownerApi("PUT", `${base(PR.GRAND_HALL)}/${PK.GH_SILVER}`, { isActive: false });
    for (const who of ["GRAND_HALL", "admin"]) {
      const all = await as(who)("GET", base(PR.GRAND_HALL));
      assert.equal(all.status, 200);
      assert.equal(all.body.count, 2, who);
      assert.equal((await as(who)("GET", `${base(PR.GRAND_HALL)}?active=false`)).body.count, 1, who);
    }
    for (const call of [api, as("host"), as("SPICE_GARDEN")]) {
      const shown = await call("GET", base(PR.GRAND_HALL));
      assert.equal(shown.status, 200);
      assert.deepEqual(shown.body.data.map((p) => p.name), ["Gold Wedding Package"]);
      assert.equal((await call("GET", `${base(PR.GRAND_HALL)}?active=true`)).body.count, 1);
      assert.equal((await call("GET", `${base(PR.GRAND_HALL)}?active=false`)).status, 403);
    }
    // The profile and the provider list hide it from hosts too.
    assert.equal((await as("host")("GET", `/api/providers/${PR.GRAND_HALL}`)).body.data.packages.length, 1);
    const listed = (await as("host")("GET", "/api/providers")).body.data.find((p) => p._id === PR.GRAND_HALL);
    assert.equal(listed.packages.length, 1);
    assert.equal((await as("GRAND_HALL")("GET", `/api/providers/${PR.GRAND_HALL}`)).body.data.packages.length, 2);

    assert.equal((await api("GET", `${base(PR.GRAND_HALL)}?active=maybe`)).status, 400);
    assert.equal((await api("GET", base(MISSING_ID))).status, 404);
  });

  test("POST creates a package; validates input, duplicate names and capacity", async () => {
    const ok = await ownerApi("POST", base(PR.GRAND_HALL), {
      name: "Platinum Reception",
      pricingType: "per_guest",
      price: 1800,
      minGuests: 300,
      maxGuests: 800,
      inclusions: ["Live music", " Dinner buffet ", "live music"]
    });
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.name, "Platinum Reception");
    assert.deepEqual(ok.body.data.inclusions, ["Live music", "Dinner buffet"], "trimmed, repeats dropped");
    assert.equal(ok.body.data.isActive, true);
    assert.ok(ok.body.data._id);

    assert.equal((await ownerApi("POST", base(PR.GRAND_HALL), { name: "Odd", pricingType: "hourly", price: 10, inclusions: ["Hall"] })).status, 400);
    assert.equal((await ownerApi("POST", base(PR.GRAND_HALL), valid({ name: "Range", minGuests: 500, maxGuests: 100 }))).status, 400);
    assert.equal((await ownerApi("POST", base(MISSING_ID), valid())).status, 404);

    const dup = await ownerApi("POST", base(PR.GRAND_HALL), valid({ name: "silver hall package" }));
    assert.equal(dup.status, 409);
    assert.equal(dup.body.error.code, "PACKAGE_NAME_TAKEN");

    const big = await ownerApi("POST", base(PR.GRAND_HALL), valid({ name: "Mega", maxGuests: 900 }));
    assert.equal(big.status, 409);
    assert.equal(big.body.error.code, "PACKAGE_EXCEEDS_CAPACITY", "a package cannot promise more guests than the venue holds");
  });

  test("price is whole taka from 0 to 1 crore", async () => {
    const post = (price, name) => ownerApi("POST", base(PR.GRAND_HALL), valid({ name, price }));
    assert.equal((await post(0, "Free tasting")).status, 201);
    assert.equal((await post(Provider.MAX_PACKAGE_PRICE, "Royal")).status, 201);
    for (const price of [-1, 0.5, 99.99, Provider.MAX_PACKAGE_PRICE + 1, "80000", null]) {
      const res = await post(price, `Bad ${price}`);
      assert.equal(res.status, 400, `price ${price}`);
      assert.equal(res.body.error.code, "VALIDATION_ERROR");
    }
  });

  test("capacity: maxGuests empty (null) means no limit; at least one inclusion is required", async () => {
    const open = await ownerApi("POST", base(PR.SHAHI_DAWAT), valid({ minGuests: 50, maxGuests: null }));
    assert.equal(open.status, 201);
    assert.equal(open.body.data.maxGuests, null);

    for (const inclusions of [undefined, [], ["  "], "Hall", Array.from({ length: 21 }, (_, i) => `Item ${i}`)]) {
      const res = await ownerApi("POST", base(PR.SHAHI_DAWAT), valid({ name: "No inclusions", inclusions }));
      assert.equal(res.status, 400, JSON.stringify(inclusions));
    }
    const pkg = `${base(PR.GRAND_HALL)}/${PK.GH_GOLD}`;
    assert.equal((await ownerApi("PUT", pkg, { inclusions: [] })).status, 400);
  });

  test("PUT updates a package and keeps the rules", async () => {
    const ok = await ownerApi("PUT", `${base(PR.GRAND_HALL)}/${PK.GH_GOLD}`, { price: 1350 });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.price, 1350);
    assert.equal(ok.body.data.name, "Gold Wedding Package");

    assert.equal((await ownerApi("PUT", `${base(PR.GRAND_HALL)}/${PK.GH_GOLD}`, {})).status, 400);
    assert.equal((await ownerApi("PUT", `${base(PR.GRAND_HALL)}/${PK.GH_GOLD}`, { minGuests: 900 })).status, 400);
    assert.equal((await ownerApi("PUT", `${base(PR.GRAND_HALL)}/${PK.GH_GOLD}`, { price: 1350.5 })).status, 400);
    assert.equal((await ownerApi("PUT", `${base(PR.GRAND_HALL)}/abc`, { price: 5 })).status, 400);
    assert.equal((await ownerApi("PUT", `${base(PR.GRAND_HALL)}/${PK.SG_FAMILY}`, { price: 5 })).status, 404, "another provider's package");
    assert.equal((await ownerApi("PUT", `${base(PR.GRAND_HALL)}/${PK.GH_GOLD}`, { name: "Silver Hall Package" })).status, 409);
  });

  test("DELETE deactivates: hidden from hosts, kept in the database, can be switched back on", async () => {
    const path = `${base(PR.GRAND_HALL)}/${PK.GH_SILVER}`;
    const off = await ownerApi("DELETE", path);
    assert.equal(off.status, 200);
    assert.equal(off.body.message, "Package deactivated.");
    assert.equal(off.body.data.isActive, false);
    const saved = await Provider.findById(PR.GRAND_HALL);
    assert.equal(saved.packages.length, 2, "kept in the database");
    assert.equal(saved.packages.id(PK.GH_SILVER).isActive, false);
    assert.equal((await ownerApi("DELETE", path)).status, 200, "deactivating twice is fine");
    assert.ok(!(await api("GET", base(PR.GRAND_HALL))).body.data.some((p) => p._id === PK.GH_SILVER));

    const on = await ownerApi("PUT", path, { isActive: true });
    assert.equal(on.status, 200);
    assert.equal(on.body.data.isActive, true);
    assert.equal((await api("GET", base(PR.GRAND_HALL))).body.count, 2);

    const missing = await ownerApi("DELETE", `${base(PR.GRAND_HALL)}/${MISSING_ID}`);
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "PACKAGE_NOT_FOUND");
  });

  test("an old package that breaks a newer rule can still be switched off, not back on", async () => {
    await Provider.updateOne({ _id: PR.GRAND_HALL, "packages._id": PK.GH_SILVER }, { $set: { "packages.$.inclusions": [] } });
    const path = `${base(PR.GRAND_HALL)}/${PK.GH_SILVER}`;
    assert.equal((await ownerApi("PUT", path, { isActive: false })).status, 200);
    assert.equal((await ownerApi("PUT", path, { isActive: true })).status, 400);
    assert.equal((await ownerApi("PUT", path, { isActive: true, inclusions: ["Hall rental"] })).status, 200);
  });

  test("two vendor accounts: only the owner creates, edits or deactivates", async () => {
    const path = `${base(PR.GRAND_HALL)}/${PK.GH_GOLD}`;
    for (const [method, url, body] of [["POST", base(PR.GRAND_HALL), valid()], ["PUT", path, { price: 1 }], ["DELETE", path]]) {
      const denied = await as("SPICE_GARDEN")(method, url, body);
      assert.equal(denied.status, 403, `${method} ${url}`);
      assert.equal(denied.body.error.code, "NOT_PROVIDER_OWNER");
    }
    const gold = (await Provider.findById(PR.GRAND_HALL)).packages.id(PK.GH_GOLD);
    assert.equal(gold.price, 1200);
    assert.equal(gold.isActive, true);
  });

  test("a pending vendor can add packages, but hosts see none until approved", async () => {
    const pending = `/api/providers/${PR.ELYSIAN}/packages`;
    assert.equal((await ownerApi("POST", pending, valid({ name: "Mini planning" }))).status, 201);
    assert.equal((await as("host")("GET", pending)).status, 404);
    assert.equal((await as("ELYSIAN")("GET", pending)).body.count, 2);
  });
});

describe("packageTotal (utils/packagePrice.js)", () => {
  const { packageTotal } = require("../utils/packagePrice");

  test("per guest = price x guests, flat = price, in whole taka", () => {
    assert.equal(packageTotal({ pricingType: "per_guest", price: 400 }, 200), 80000);
    assert.equal(packageTotal({ pricingType: "flat", price: 80000 }, 200), 80000);
    assert.equal(packageTotal({ pricingType: "flat", price: 80000 }), 80000, "flat needs no guest count");
    assert.equal(packageTotal({ pricingType: "per_guest", price: 0 }, 50), 0);
  });

  test("returns null for anything it cannot price", () => {
    assert.equal(packageTotal({ pricingType: "per_guest", price: 400 }), null);
    assert.equal(packageTotal({ pricingType: "per_guest", price: 400 }, 0), null);
    assert.equal(packageTotal({ pricingType: "per_guest", price: 400 }, 2.5), null);
    assert.equal(packageTotal({ pricingType: "per_guest", price: 0.1 }, 3), null);
    assert.equal(packageTotal({ pricingType: "hourly", price: 400 }, 3), null);
    assert.equal(packageTotal(null, 3), null);
  });
});

describe("capacity", () => {
  const cap = (id) => `/api/providers/${id}/capacity`;
  const check = (id, body) => api("POST", `/api/providers/${id}/capacity/check`, body);

  test("GET and PUT capacity", async () => {
    const got = await api("GET", cap(PR.SHAHI_DAWAT));
    assert.equal(got.status, 200);
    assert.deepEqual(got.body.data, { minGuests: 50, maxGuests: 1500 });

    const ok = await ownerApi("PUT", cap(PR.SHAHI_DAWAT), { minGuests: 60, maxGuests: 2000 });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data, { minGuests: 60, maxGuests: 2000 });

    assert.equal((await ownerApi("PUT", cap(PR.SHAHI_DAWAT), {})).status, 400);
    assert.equal((await ownerApi("PUT", cap(PR.SHAHI_DAWAT), { minGuests: 500, maxGuests: 100 })).status, 400);
    assert.equal((await ownerApi("PUT", cap(PR.SHAHI_DAWAT), { maxGuests: -3 })).status, 400);
    assert.equal((await api("GET", cap(MISSING_ID))).status, 404);
  });

  test("PUT cannot shrink capacity below an active package", async () => {
    const res = await ownerApi("PUT", cap(PR.SPICE_GARDEN), { maxGuests: 120 });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "CAPACITY_BELOW_PACKAGE");
    assert.match(res.body.error.message, /Corporate Lunch/);

    await ownerApi("PUT", `/api/providers/${PR.SPICE_GARDEN}/packages/${PK.SG_CORPORATE}`, { isActive: false });
    assert.equal((await ownerApi("PUT", cap(PR.SPICE_GARDEN), { maxGuests: 120 })).status, 200);
  });

  test("POST check reports capacity, blackout and shift problems", async () => {
    const ok = await check(PR.GRAND_HALL, { date: day(20), guestCount: 300, shift: "evening" });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.available, true);
    assert.deepEqual(ok.body.data.reasons, []);

    const tooMany = await check(PR.GRAND_HALL, { date: day(20), guestCount: 900 });
    assert.equal(tooMany.body.data.available, false);
    assert.deepEqual(tooMany.body.data.reasons, ["GUEST_COUNT_ABOVE_MAXIMUM"]);

    const tooFew = await check(PR.GRAND_HALL, { date: day(10), guestCount: 20 });
    assert.deepEqual(tooFew.body.data.reasons, ["GUEST_COUNT_BELOW_MINIMUM", "DATE_BLACKED_OUT"]);

    const closed = await check(PR.SPICE_GARDEN, { date: day(20), guestCount: 50, shift: "morning" });
    assert.deepEqual(closed.body.data.reasons, ["SHIFT_UNAVAILABLE"]);
  });

  test("POST check validates input and needs a capacity", async () => {
    assert.equal((await check(PR.GRAND_HALL, { date: "2000-01-01", guestCount: 100 })).status, 400);
    assert.equal((await check(PR.GRAND_HALL, { date: "2026-02-30", guestCount: 100 })).status, 400);
    assert.equal((await check(PR.GRAND_HALL, { date: day(5), guestCount: 0 })).status, 400);
    assert.equal((await check(PR.GRAND_HALL, { date: day(5), guestCount: 100, shift: "midnight" })).status, 400);
    assert.equal((await check(MISSING_ID, { date: day(5), guestCount: 100 })).status, 404);

    // A new profile is not approved yet, so only its owner can see (and check) it.
    const created = await newProvider();
    const noCap = await api("POST", `/api/providers/${created.body.data._id}/capacity/check`, { date: day(5), guestCount: 100 }, { cookie: created.cookie });
    assert.equal(noCap.status, 409);
    assert.equal(noCap.body.error.code, "CAPACITY_NOT_SET");
  });
});

describe("availability", () => {
  const avail = (id, qs = "") => api("GET", `/api/providers/${id}/availability${qs}`);
  const blackout = (id, body) => ownerApi("POST", `/api/providers/${id}/availability/blackout-dates`, body);
  const shift = (id, name, body) => ownerApi("PUT", `/api/providers/${id}/availability/shifts/${name}`, body);

  test("GET: the owner sees blackout dates with reasons and a day-by-day calendar", async () => {
    const res = await ownerApi("GET", `/api/providers/${PR.GRAND_HALL}/availability?from=${day(5)}&to=${day(15)}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.calendar.length, 11);
    assert.equal(res.body.data.today, day(0));
    assert.deepEqual(res.body.data.blackoutDates.map((b) => [b.date, b.reason]), [[day(10), "Annual maintenance"]]);
    const blocked = res.body.data.calendar.find((d) => d.date === day(10));
    assert.equal(blocked.available, false);
    assert.equal(blocked.reason, "DATE_BLACKED_OUT");

    const defaults = await avail(PR.SPICE_GARDEN);
    assert.equal(defaults.body.data.calendar.length, 30);
    assert.deepEqual(defaults.body.data.calendar[0].availableShifts, ["afternoon", "evening"]);

    assert.equal((await avail(PR.GRAND_HALL, `?from=${day(5)}&to=${day(1)}`)).status, 400);
    assert.equal((await avail(PR.GRAND_HALL, `?from=${day(0)}&to=${day(120)}`)).status, 400);
    assert.equal((await avail(PR.GRAND_HALL, "?from=tomorrow")).status, 400);
    assert.equal((await avail(MISSING_ID)).status, 404);
  });

  test("GET for hosts and visitors: free/busy and shift times only, never the private reason (#18)", async () => {
    for (const call of [api, as("host"), as("SPICE_GARDEN")]) {
      const res = await call("GET", `/api/providers/${PR.GRAND_HALL}/availability?from=${day(9)}&to=${day(11)}`);
      assert.equal(res.status, 200);
      assert.equal(res.body.data.blackoutDates, undefined);
      assert.ok(!JSON.stringify(res.body).includes("Annual maintenance"), "no blackout reason");
      assert.deepEqual(res.body.data.calendar.map((d) => Object.keys(d).sort()), [0, 1, 2].map(() => ["availableShifts", "available", "date"].sort()));
      assert.deepEqual(res.body.data.calendar.map((d) => d.available), [true, false, true]);
      assert.deepEqual(res.body.data.shifts.map((s) => s.name), ["morning", "afternoon", "evening"]);
    }
    // Not approved: hidden from everyone but the owner and admins.
    const elysian = `/api/providers/${PR.ELYSIAN}/availability`;
    assert.equal((await api("GET", elysian)).status, 404);
    assert.equal((await as("host")("GET", elysian)).status, 404);
    assert.equal((await as("ELYSIAN")("GET", elysian)).status, 200, "pending vendors still see and edit their own");
    assert.equal((await as("admin")("GET", elysian)).body.data.blackoutDates.length, 0);
  });

  test("only the owner changes availability; a second vendor account gets 403", async () => {
    const gh = `/api/providers/${PR.GRAND_HALL}/availability`;
    for (const [method, path, body] of [
      ["POST", `${gh}/blackout-dates`, { date: day(20) }],
      ["DELETE", `${gh}/blackout-dates/${day(10)}`],
      ["PUT", `${gh}/shifts/evening`, { isAvailable: false }]
    ]) {
      const res = await as("SPICE_GARDEN")(method, path, body);
      assert.equal(res.status, 403, `${method} ${path}`);
      assert.equal(res.body.error.code, "NOT_PROVIDER_OWNER");
      assert.equal((await api(method, path, body)).status, 401);
    }
    const saved = await Provider.findById(PR.GRAND_HALL);
    assert.deepEqual(saved.blackoutDates.map((b) => b.date), [day(10)]);
    assert.equal(saved.shifts.find((s) => s.name === "evening").isAvailable, true);

    // A pending vendor may edit their own.
    assert.equal((await blackout(PR.ELYSIAN, { date: day(3) })).status, 201);
  });

  test("POST blackout date: adds once, rejects past dates, and a duplicate only updates the reason", async () => {
    const ok = await blackout(PR.SPICE_GARDEN, { date: day(30), reason: "Eid holiday" });
    assert.equal(ok.status, 201);
    assert.ok(ok.body.data.some((b) => b.date === day(30) && b.reason === "Eid holiday"));

    const dup = await blackout(PR.SPICE_GARDEN, { date: day(30), reason: "Eid holidays (3 days)" });
    assert.equal(dup.status, 200);
    const stored = (await Provider.findById(PR.SPICE_GARDEN)).blackoutDates.filter((b) => b.date === day(30));
    assert.deepEqual(stored.map((b) => b.reason), ["Eid holidays (3 days)"], "never added twice");

    assert.equal((await blackout(PR.SPICE_GARDEN, { date: day(-1) })).status, 400, "yesterday");
    assert.equal((await blackout(PR.SPICE_GARDEN, { date: day(0) })).status, 201, "today (in Dhaka) is allowed");

    assert.equal((await blackout(PR.SPICE_GARDEN, { date: "2000-01-01" })).status, 400);
    assert.equal((await blackout(PR.SPICE_GARDEN, { date: "30/12/2026" })).status, 400);
    assert.equal((await blackout(PR.SPICE_GARDEN, {})).status, 400);
    assert.equal((await blackout(MISSING_ID, { date: day(30) })).status, 404);
  });

  test("POST blackout date: simultaneous requests add the date only once", async () => {
    const results = await Promise.all([blackout(PR.SPICE_GARDEN, { date: day(40) }), blackout(PR.SPICE_GARDEN, { date: day(40) })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 201]);
    const stored = (await Provider.findById(PR.SPICE_GARDEN)).blackoutDates.filter((b) => b.date === day(40));
    assert.equal(stored.length, 1);
  });

  test("DELETE blackout date", async () => {
    const ok = await ownerApi("DELETE", `/api/providers/${PR.GRAND_HALL}/availability/blackout-dates/${day(10)}`);
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.length, 0);
    const again = await ownerApi("DELETE", `/api/providers/${PR.GRAND_HALL}/availability/blackout-dates/${day(10)}`);
    assert.equal(again.status, 404);
    assert.equal(again.body.error.code, "BLACKOUT_DATE_NOT_FOUND");
    assert.equal((await ownerApi("DELETE", `/api/providers/${PR.GRAND_HALL}/availability/blackout-dates/someday`)).status, 400);

    // A past blackout stays: the past can't be changed.
    await Provider.updateOne({ _id: PR.GRAND_HALL }, { $push: { blackoutDates: { date: day(-3), reason: "Old" } } });
    const past = await ownerApi("DELETE", `/api/providers/${PR.GRAND_HALL}/availability/blackout-dates/${day(-3)}`);
    assert.equal(past.status, 400);
    assert.match(past.body.error.message, /past/);
    assert.equal((await Provider.findById(PR.GRAND_HALL)).blackoutDates.length, 1);
  });

  test("PUT shift updates times and availability; blocks overlaps", async () => {
    const ok = await shift(PR.GRAND_HALL, "evening", { endTime: "23:30", isAvailable: false });
    assert.equal(ok.status, 200);
    assert.deepEqual(ok.body.data, { name: "evening", startTime: "18:00", endTime: "23:30", isAvailable: false });

    const overlap = await shift(PR.GRAND_HALL, "afternoon", { endTime: "19:00" });
    assert.equal(overlap.status, 409);
    assert.equal(overlap.body.error.code, "SHIFT_OVERLAP");

    assert.equal((await shift(PR.GRAND_HALL, "afternoon", {})).status, 400);
    assert.equal((await shift(PR.GRAND_HALL, "afternoon", { startTime: "25:00" })).status, 400);
    assert.equal((await shift(PR.GRAND_HALL, "afternoon", { startTime: "16:00", endTime: "14:00" })).status, 400);
    assert.equal((await shift(PR.GRAND_HALL, "afternoon", { isAvailable: "no" })).status, 400);
    assert.equal((await shift(PR.GRAND_HALL, "midnight", { isAvailable: false })).status, 404);
    assert.equal((await shift(MISSING_ID, "evening", { isAvailable: false })).status, 404);
  });

  test("PUT shift: the end must be after the start", async () => {
    for (const [startTime, endTime] of [["14:00", "14:00"], ["16:00", "13:00"]]) {
      const res = await shift(PR.GRAND_HALL, "afternoon", { startTime, endTime });
      assert.equal(res.status, 400, `${startTime}-${endTime}`);
      assert.match(res.body.error.message, /before endTime/);
    }
    assert.equal((await shift(PR.GRAND_HALL, "morning", { startTime: "07:00", endTime: "12:30" })).status, 200, "touching, not overlapping");
    assert.equal((await shift(PR.GRAND_HALL, "morning", { endTime: "13:30" })).body.error.code, "SHIFT_OVERLAP");
  });
});

describe("availability helpers (utils/availability.js, #18)", () => {
  const { isAvailable, dayAvailability, todayInDhaka, dhakaDateOf } = require("../utils/availability");
  const provider = {
    blackoutDates: [{ date: "2026-12-20", reason: "Wedding" }],
    shifts: [
      { name: "morning", startTime: "08:00", endTime: "12:00", isAvailable: false },
      { name: "afternoon", startTime: "13:00", endTime: "17:00", isAvailable: true },
      { name: "evening", startTime: "18:00", endTime: "23:00", isAvailable: true }
    ]
  };
  const now = new Date("2026-12-10T06:00:00Z");

  test("dates are Dhaka days: late at night is not shifted to the day before", () => {
    // 01:30 on 5 December in Dhaka is still 4 December in UTC.
    assert.equal(todayInDhaka(new Date("2026-12-04T19:30:00Z")), "2026-12-05");
    assert.equal(todayInDhaka(new Date("2026-12-04T17:59:59Z")), "2026-12-04", "23:59 in Dhaka");
    assert.equal(todayInDhaka(new Date("2026-12-04T18:00:00Z")), "2026-12-05", "midnight in Dhaka");
    assert.equal(dhakaDateOf("2026-12-31T20:00:00Z"), "2027-01-01");
    // So on a UTC server at 19:30 UTC, the Dhaka "today" can be picked and "yesterday" is the 4th.
    const lateNight = new Date("2026-12-04T19:30:00Z");
    assert.equal(isAvailable(provider, "2026-12-05", "evening", { now: lateNight }), true);
    assert.equal(isAvailable(provider, "2026-12-04", "evening", { now: lateNight }), false, "already past in Dhaka");
  });

  test("isAvailable: true for a free day and shift, false when blocked, shift off, past or invalid", () => {
    assert.equal(isAvailable(provider, "2026-12-15", undefined, { now }), true, "any shift");
    assert.equal(isAvailable(provider, "2026-12-15", "evening", { now }), true);
    assert.equal(isAvailable(provider, "2026-12-10", "evening", { now }), true, "today");
    assert.equal(isAvailable(provider, "2026-12-15", "morning", { now }), false, "shift switched off");
    assert.equal(isAvailable(provider, "2026-12-20", "evening", { now }), false, "blacked out");
    assert.equal(isAvailable(provider, "2026-12-20", undefined, { now }), false);
    assert.equal(isAvailable(provider, "2026-12-09", "evening", { now }), false, "past");
    assert.equal(isAvailable(provider, "2026-02-30", undefined, { now }), false, "not a real date");
    assert.equal(isAvailable(provider, "20/12/2026", undefined, { now }), false);
    const allOff = { ...provider, shifts: provider.shifts.map((s) => ({ ...s, isAvailable: false })) };
    assert.equal(isAvailable(allOff, "2026-12-15", undefined, { now }), false, "every shift off");
  });

  // #101: active bookings reach the check as provider.bookedSlots (attachBookedSlots in utils/bookings.js).
  test("a confirmed booking makes that day and shift busy", () => {
    const providerWithBooking = { ...provider, bookedSlots: [{ date: "2026-12-15", shift: "evening" }] };
    assert.equal(isAvailable(providerWithBooking, "2026-12-15", "evening", { now }), false);
    assert.equal(isAvailable(providerWithBooking, "2026-12-15", "afternoon", { now }), true);
    assert.equal(isAvailable(providerWithBooking, "2026-12-16", "evening", { now }), true, "only that day");
    assert.equal(dayAvailability(providerWithBooking, "2026-12-15", "evening").reason, "BOOKED");
    const allBooked = { ...provider, bookedSlots: ["afternoon", "evening"].map((shift) => ({ date: "2026-12-15", shift })) };
    assert.deepEqual(dayAvailability(allBooked, "2026-12-15"), { available: false, reason: "BOOKED", availableShifts: [] });
  });
});

describe("notifications", () => {
  const path = (id) => `/api/providers/${id}/notifications`;

  test("GET lists newest first with an unread count", async () => {
    const res = await ownerApi("GET", path(PR.GRAND_HALL));
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 2);
    assert.equal(res.body.unreadCount, 1);
    assert.equal(res.body.data[0]._id, NT.GH_APPROVED);
    assert.equal((await ownerApi("GET", `${path(PR.GRAND_HALL)}?unread=true`)).body.count, 1);
    assert.equal((await ownerApi("GET", `${path(PR.GRAND_HALL)}?unread=1`)).status, 400);
    assert.equal((await ownerApi("GET", path(MISSING_ID))).status, 404);
  });

  test("PUT marks chosen or all notifications as read/unread", async () => {
    const all = await ownerApi("PUT", path(PR.GRAND_HALL), { all: true });
    assert.equal(all.status, 200);
    assert.equal(all.body.updated, 1);
    assert.equal(all.body.unreadCount, 0);

    const one = await ownerApi("PUT", path(PR.GRAND_HALL), { notificationIds: [NT.GH_WELCOME], read: false });
    assert.equal(one.status, 200);
    assert.equal(one.body.unreadCount, 1);

    assert.equal((await ownerApi("PUT", path(PR.GRAND_HALL), {})).status, 400);
    assert.equal((await ownerApi("PUT", path(PR.GRAND_HALL), { all: true, notificationIds: [NT.GH_WELCOME] })).status, 400);
    assert.equal((await ownerApi("PUT", path(PR.GRAND_HALL), { notificationIds: ["abc"] })).status, 400);
    assert.equal((await ownerApi("PUT", path(PR.GRAND_HALL), { all: true, read: "yes" })).status, 400);
    const missing = await ownerApi("PUT", path(PR.GRAND_HALL), { notificationIds: [NT.SG_APPROVED] });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.error.code, "NOTIFICATION_NOT_FOUND");
  });
});

describe("admin credential review", () => {
  test("only a logged-in admin: logged out 401; vendor, host and coordinator 403; headers and old tokens ignored", async () => {
    const coordinator = await registerVendor("coordinator");
    for (const [method, path, body] of [
      ["GET", "/api/admin/credentials"],
      ["GET", `/api/admin/credentials/${PR.ELYSIAN}`],
      ["POST", `/api/admin/credentials/${PR.ELYSIAN}/approve`, {}],
      ["POST", `/api/admin/credentials/${PR.ELYSIAN}/reject`, { reason: "Documents do not match the owner." }]
    ]) {
      const label = `${method} ${path}`;
      const anonymous = await api(method, path, body, { headers: { "x-user-role": "admin", authorization: "Bearer not-a-real-token-at-all-0000000000000000000" } });
      assert.equal(anonymous.status, 401, label);
      assert.equal(anonymous.body.error.code, "AUTH_REQUIRED");
      for (const cookie of [COOKIES.ELYSIAN, COOKIES.GRAND_HALL, COOKIES.host, coordinator]) {
        const denied = await api(method, path, body, { cookie, headers: { "x-user-role": "admin" } });
        assert.equal(denied.status, 403, label);
        assert.equal(denied.body.error.code, "FORBIDDEN");
      }
    }
    assert.equal((await Provider.findById(PR.ELYSIAN)).credential.status, "pending");
    assert.equal(await VerificationLog.countDocuments(), 0);
  });

  test("GET lists the pending queue by default and filters by status", async () => {
    const pending = await admin("GET", "/api/admin/credentials");
    assert.equal(pending.status, 200);
    assert.deepEqual(pending.body.data.map((c) => c.name), ["Elysian"]);
    assert.equal(pending.body.data[0].documentsCount, 2);
    assert.equal((await admin("GET", "/api/admin/credentials?status=approved")).body.count, 3);
    assert.equal((await admin("GET", "/api/admin/credentials?status=all")).body.count, 4);
    assert.equal((await admin("GET", "/api/admin/credentials?status=lost")).status, 400);
  });

  test("GET one credential with its documents", async () => {
    const res = await admin("GET", `/api/admin/credentials/${PR.ELYSIAN}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.provider.name, "Elysian");
    assert.equal(res.body.data.credential.documents.length, 2);
    assert.equal((await admin("GET", "/api/admin/credentials/abc")).status, 400);
    assert.equal((await admin("GET", `/api/admin/credentials/${MISSING_ID}`)).status, 404);
  });

  test("approve: only pending credentials, once, and the provider is notified", async () => {
    const res = await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/approve`, { note: "All good" }, { headers: { "x-user-name": "Spoofed" } });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.credential.status, "approved");
    assert.equal(res.body.data.credential.reviewedBy, String(ADMIN_USER.id), "the admin's user id, not a typed name");
    const notes = await ownerApi("GET", `/api/providers/${PR.ELYSIAN}/notifications?unread=true`);
    assert.ok(notes.body.data.some((n) => n.title === "You are verified"));

    const again = await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/approve`);
    assert.equal(again.status, 409);
    assert.equal(again.body.error.code, "CREDENTIAL_NOT_PENDING");
    assert.equal((await admin("POST", `/api/admin/credentials/${PR.GRAND_HALL}/approve`)).status, 409);
    assert.equal((await admin("POST", `/api/admin/credentials/${MISSING_ID}/approve`)).status, 404);
    assert.equal((await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/approve`, { note: 5 })).status, 400);
  });

  test("reject needs a reason; the provider can resubmit and get back in the queue", async () => {
    assert.equal((await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/reject`, {})).status, 400);
    assert.equal((await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/reject`, { reason: "blurry" })).status, 400);

    const res = await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/reject`, { reason: "The trade license photo is blurry." });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.credential.status, "rejected");
    assert.equal(res.body.data.credential.rejectionReason, "The trade license photo is blurry.");
    assert.equal((await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/reject`, { reason: "The trade license photo is blurry." })).status, 409);

    for (const type of ["trade_license", "tax_certificate", "food_safety_license"]) {
      assert.ok([200, 201].includes((await uploadDocument(PR.ELYSIAN, type, PDF)).status));
    }
    const resubmit = await ownerApi("POST", `/api/providers/${PR.ELYSIAN}/documents/submit`);
    assert.equal(resubmit.status, 200);
    assert.equal(resubmit.body.data.status, "pending");
    assert.equal(resubmit.body.data.rejectionReason, "");
  });

  test("simultaneous approve and reject: only one review wins", async () => {
    const results = await Promise.all([
      admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/approve`),
      admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/reject`, { reason: "Documents do not match the owner." })
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    const provider = await Provider.findById(PR.ELYSIAN);
    assert.equal(provider.notifications.filter((n) => n.type === "credential").length, 2, "submitted + one review");
  });
});

describe("verification workflow (#20)", () => {
  const queue = (query = "") => admin("GET", `/api/admin/credentials${query}`);
  const decide = (id, decision, body) => admin("POST", `/api/admin/credentials/${id}/${decision}`, body);
  const REASON = "The registration number does not match.";
  const userOf = (email) => User.findOne({ email });
  const uploadProof = (cookie, bytes = PDF, proofType = "orphanage_registration") =>
    sendForm("/api/coordinator/credential", { fields: { proofType }, field: "file", bytes, type: "application/pdf", name: "registration.pdf", cookie });

  // A new coordinator who uploaded their proof. Returns { cookie, user, id } (id = the queue id).
  async function pendingCoordinator() {
    const cookie = await registerVendor("coordinator");
    const res = await uploadProof(cookie);
    assert.equal(res.status, 201);
    const user = await User.findOne({ role: "coordinator" }).sort({ createdAt: -1 });
    return { cookie, user, id: res.body.data._id };
  }

  test("a coordinator uploads one private proof and joins the same queue as vendors", async () => {
    const cookie = await registerVendor("coordinator");
    const empty = await api("GET", "/api/coordinator/credential", undefined, { cookie });
    assert.equal(empty.body.data.status, "not_submitted");

    assert.equal((await uploadProof(cookie, EXE)).body.error.code, "FILE_TYPE_NOT_ALLOWED", "a renamed .exe is refused");
    assert.equal((await uploadProof(cookie, PDF, "selfie")).status, 400);
    assert.equal((await uploadProof(COOKIES.host)).status, 403, "hosts have nothing to upload here");
    assert.equal((await uploadProof(null)).status, 401);

    const res = await uploadProof(cookie);
    assert.equal(res.status, 201);
    assert.equal(res.body.data.status, "pending");
    assert.equal(res.body.data.document.fileUrl, `/api/coordinator/credential/${res.body.data._id}/file`);
    assert.ok(!/cloudinary|publicId|"url"/.test(JSON.stringify(res.body)), "no storage link is returned");
    assert.equal(cloud.uploads.at(-1).type, "authenticated");

    const all = await queue();
    assert.deepEqual(all.body.data.map((r) => [r.kind, r.status]), [["vendor", "pending"], ["coordinator", "pending"]]);
    const row = all.body.data[1];
    assert.equal(row.id, res.body.data._id);
    assert.equal(row.coordinatorType, "orphanage");
    assert.equal((await queue("?type=coordinator")).body.count, 1);
    assert.deepEqual((await queue("?type=vendor")).body.data.map((r) => r.name), ["Elysian"]);
    assert.equal((await queue("?type=donor")).status, 400);

    const detail = await admin("GET", `/api/admin/credentials/${row.id}`);
    assert.equal(detail.status, 200);
    assert.equal(detail.body.data.kind, "coordinator");
    assert.equal(detail.body.data.user.coordinatorType, "orphanage");
    assert.equal(detail.body.data.credential.proofType, "orphanage_registration");
  });

  test("the proof file opens only for its coordinator and admins", async () => {
    const { cookie, id } = await pendingCoordinator();
    const other = await registerVendor("coordinator");
    globalThis.fetch = async () => new Response(PDF, { status: 200 });
    const path = `/api/coordinator/credential/${id}/file`;
    assert.equal((await api("GET", path)).status, 401);
    for (const who of [other, COOKIES.host, COOKIES.ELYSIAN]) assert.equal((await api("GET", path, undefined, { cookie: who })).status, 403);
    for (const who of [cookie, COOKIES.admin]) {
      const res = await realFetch(`${base}${path}`, { headers: { Cookie: `${COOKIE_NAME}=${who}` } });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get("content-type"), "application/pdf");
      assert.equal(res.headers.get("cache-control"), "private, no-store");
    }
  });

  test("approving a vendor changes both statuses, logs the admin's id and notifies the vendor", async () => {
    const owner = await userOf("hello@elysian.example.com");
    assert.equal(owner.status, "pending");
    const res = await decide(PR.ELYSIAN, "approve", { note: "Looks right." });
    assert.equal(res.status, 200);
    assert.equal(res.body.data.credential.status, "approved");
    assert.equal(res.body.data.user.status, "active");
    assert.equal((await Provider.findById(PR.ELYSIAN)).credential.status, "approved");
    assert.equal((await User.findById(owner._id)).status, "active", "User.status mirrors the credential");

    const logs = await VerificationLog.find({ targetUser: owner._id });
    assert.equal(logs.length, 1);
    assert.equal(String(logs[0].admin), String(ADMIN_USER.id));
    assert.equal(logs[0].decision, "approved");
    assert.equal(logs[0].reason, "Looks right.");
    assert.equal(logs[0].previousStatus, "pending");
    assert.ok(logs[0].decidedAt instanceof Date);
    assert.equal(res.body.data.history[0].admin.name, "Site Admin");

    const inbox = await as("ELYSIAN")("GET", "/api/notifications");
    assert.equal(inbox.status, 200);
    assert.equal(inbox.body.unreadCount, 1);
    assert.equal(inbox.body.data[0].message, "You are approved.");
  });

  test("rejecting a coordinator needs a reason, changes both statuses, and resubmitting puts them back in the queue", async () => {
    const { cookie, user, id } = await pendingCoordinator();
    assert.equal((await decide(id, "reject", {})).status, 400);
    assert.equal((await decide(id, "reject", { reason: "   " })).status, 400);

    const res = await decide(id, "reject", { reason: REASON });
    assert.equal(res.status, 200);
    assert.equal((await CoordinatorCredential.findById(id)).status, "rejected");
    assert.equal((await User.findById(user._id)).status, "rejected");
    const inbox = await api("GET", "/api/notifications", undefined, { cookie });
    assert.equal(inbox.body.data[0].message, `Rejected: ${REASON}`);
    assert.equal((await queue("?type=coordinator")).body.count, 0);
    const mine = await api("GET", "/api/coordinator/credential", undefined, { cookie });
    assert.equal(mine.body.data.rejectionReason, REASON);

    const again = await uploadProof(cookie, PDF, "organization_letter");
    assert.equal(again.status, 200);
    assert.equal(again.body.data.status, "pending");
    assert.equal(again.body.data.rejectionReason, "");
    assert.equal((await User.findById(user._id)).status, "pending");
    assert.equal((await queue("?type=coordinator")).body.data[0].id, id, "back in the queue");
    assert.equal(cloud.destroyed.length, 1, "the old file is deleted");

    assert.equal((await decide(id, "approve")).status, 200);
    assert.equal((await User.findById(user._id)).status, "active");
    assert.deepEqual((await VerificationLog.find({ targetUser: user._id }).sort({ decidedAt: 1 })).map((l) => l.decision), ["rejected", "approved"]);
  });

  test("a rejected vendor who resubmits is pending again in both places", async () => {
    await decide(PR.ELYSIAN, "reject", { reason: REASON });
    const owner = await userOf("hello@elysian.example.com");
    assert.equal(owner.status, "rejected");
    for (const type of ["trade_license", "tax_certificate", "food_safety_license"]) await uploadDocument(PR.ELYSIAN, type, PDF);
    assert.equal((await ownerApi("POST", `/api/providers/${PR.ELYSIAN}/documents/submit`)).status, 200);
    assert.equal((await User.findById(owner._id)).status, "pending");
    assert.deepEqual((await queue()).body.data.map((r) => r.name), ["Elysian"]);
  });

  test("an approved vendor who changes a document is pending in both places, never only one", async () => {
    await uploadDocument(PR.GRAND_HALL, "trade_license", PDF);
    assert.equal((await Provider.findById(PR.GRAND_HALL)).credential.status, "pending");
    assert.equal((await userOf("bookings@grandhall.example.com")).status, "pending");
  });

  test("two admins deciding at once: one wins, one log entry, one notification", async () => {
    const { user, id } = await pendingCoordinator();
    const results = await Promise.all([decide(id, "approve"), decide(id, "reject", { reason: REASON })]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(results.find((r) => r.status === 409).body.error.code, "CREDENTIAL_NOT_PENDING");
    assert.equal(await VerificationLog.countDocuments({ targetUser: user._id }), 1);
    assert.equal(await Notification.countDocuments({ user: user._id }), 1);
    const winner = (await CoordinatorCredential.findById(id)).status;
    assert.equal((await User.findById(user._id)).status, winner === "approved" ? "active" : "rejected");
  });

  test("an admin can't review their own account", async () => {
    const created = await newProvider({ email: "self.review@example.com" });
    const id = created.body.data._id;
    for (const type of ["trade_license", "tax_certificate", "food_safety_license"]) await uploadDocument(id, type, PDF);
    await api("POST", `/api/providers/${id}/documents/submit`, undefined, { cookie: created.cookie });
    const owner = await User.findById(created.body.data.owner);
    // The vendor account is promoted to admin (npm run create-admin with the same email).
    await createAdmin({ name: owner.name, email: owner.email, password: "correct horse" });
    const selfCookie = await login(owner.email, "correct horse");

    const res = await api("POST", `/api/admin/credentials/${id}/approve`, {}, { cookie: selfCookie });
    assert.equal(res.status, 403);
    assert.equal(res.body.error.code, "SELF_REVIEW");
    assert.equal((await Provider.findById(id)).credential.status, "pending");
    assert.equal(await VerificationLog.countDocuments(), 0);
  });

  test("decideVerification: only admins, pending by default, and #21 can reject an approved account", async () => {
    const { decideVerification } = require("../utils/verification");
    const adminUser = await User.findById(ADMIN_USER.id);
    const grandHall = await userOf("bookings@grandhall.example.com");
    await assert.rejects(decideVerification(grandHall, "rejected", REASON, adminUser), { code: "CREDENTIAL_NOT_PENDING" });
    await assert.rejects(decideVerification(grandHall, "rejected", REASON, grandHall), { code: "FORBIDDEN" });
    await assert.rejects(decideVerification(adminUser, "approved", "", adminUser), { code: "SELF_REVIEW" });
    await assert.rejects(decideVerification(await User.findOne({ role: "host" }), "approved", "", adminUser), { code: "NOT_REVIEWABLE" });

    await decideVerification(grandHall, "rejected", "Health certificate expired.", adminUser, { from: ["pending", "approved"] });
    assert.equal((await Provider.findById(PR.GRAND_HALL)).credential.status, "rejected");
    assert.equal((await User.findById(grandHall._id)).status, "rejected");
    assert.equal((await VerificationLog.findOne({ targetUser: grandHall._id })).previousStatus, "approved");
    assert.equal((await api("GET", `/api/providers/${PR.GRAND_HALL}`)).status, 404, "hosts no longer see it");
  });

  test("notifications: each user sees and marks only their own", async () => {
    const { notify } = require("../utils/notify");
    const elysian = await userOf("hello@elysian.example.com");
    const grandHall = await userOf("bookings@grandhall.example.com");
    const mine = await notify(elysian._id, "  First  ");
    await notify(elysian._id, "Second");
    const theirs = await notify(grandHall._id, "Not yours");
    assert.equal(mine.message, "First");

    assert.equal((await api("GET", "/api/notifications")).status, 401);
    const list = await as("ELYSIAN")("GET", "/api/notifications");
    assert.deepEqual(list.body.data.map((n) => n.message), ["Second", "First"]);

    const marked = await as("ELYSIAN")("PUT", "/api/notifications/read", { ids: [String(mine._id), String(theirs._id)] });
    assert.equal(marked.status, 200);
    assert.equal(marked.body.updated, 1, "someone else's id is ignored");
    assert.equal(marked.body.unreadCount, 1);
    assert.equal((await Notification.findById(theirs._id)).read, false);
    assert.equal((await as("ELYSIAN")("GET", "/api/notifications?unread=true")).body.count, 1);
    assert.equal((await as("ELYSIAN")("PUT", "/api/notifications/read", { all: true })).body.unreadCount, 0);
    assert.equal((await as("ELYSIAN")("PUT", "/api/notifications/read", {})).status, 400);
    assert.equal((await as("ELYSIAN")("PUT", "/api/notifications/read", { ids: ["nope"] })).status, 400);
    await assert.rejects(notify(null, "x"));
  });
});

describe("bookable vendors and revoking (#21)", () => {
  const { isBookable, filterBookable } = require("../middleware/providerAccess");
  const REVOKE_REASON = "The food safety license was withdrawn by the authority.";
  // null = a visitor (logged out); otherwise a key of COOKIES.
  const call = (who) => (who ? as(who) : api);
  const revoke = (id, body = { reason: REVOKE_REASON }, who = "admin") => as(who)("POST", `/api/admin/credentials/${id}/revoke`, body);
  const listNames = async (who) => (await call(who)("GET", "/api/providers")).body.data.map((p) => p.name);
  const searchNames = async (who) => (await call(who)("GET", "/api/search/providers")).body.data.map((p) => p.name).sort();
  // Every read route a host or visitor can open for one vendor.
  const publicPaths = (id) => [`/api/providers/${id}`, `/api/providers/${id}/packages`, `/api/providers/${id}/capacity`, `/api/providers/${id}/availability`];

  // Shahi Dawat rejected in both places, as #20 leaves a rejected vendor.
  async function rejectShahiDawat() {
    await Provider.updateOne({ _id: PR.SHAHI_DAWAT }, { $set: { "credential.status": "rejected", "credential.rejectionReason": "Expired trade license." } });
    await User.updateOne({ _id: IDS.users.SHAHI_DAWAT }, { $set: { status: "rejected" } });
  }

  test("isBookable(): approved, active and an active owner, all three at once", () => {
    const ok = { credential: { status: "approved" }, isActive: true, owner: { status: "active" } };
    assert.equal(isBookable(ok), true);
    assert.equal(isBookable({ ...ok, owner: new mongoose.Types.ObjectId() }, { status: "active" }), true, "the owner can be passed separately");
    for (const status of ["not_submitted", "pending", "rejected"]) assert.equal(isBookable({ ...ok, credential: { status } }), false, status);
    assert.equal(isBookable({ ...ok, isActive: false }), false, "switched off");
    assert.equal(isBookable({ ...ok, isActive: "true" }), false, "only a real true counts");
    for (const status of ["pending", "rejected"]) assert.equal(isBookable({ ...ok, owner: { status } }), false, `owner ${status}`);
    assert.equal(isBookable({ ...ok, owner: new mongoose.Types.ObjectId() }), false, "an owner that was not loaded is never trusted");
    assert.equal(isBookable({ ...ok, owner: null }), false);
    assert.equal(isBookable({ ...ok, credential: undefined }), false);
    assert.equal(isBookable(null), false);
    assert.equal(isBookable(undefined), false);
  });

  test("isBookable() on a provider loaded with its owner, the way Module 3 bookings will call it", async () => {
    const load = (id) => Provider.findById(id).populate("owner", "status");
    assert.equal(isBookable(await load(PR.GRAND_HALL)), true);
    assert.equal(isBookable(await load(PR.ELYSIAN)), false, "pending");
    assert.equal(isBookable(await Provider.findById(PR.GRAND_HALL)), false, "without its owner loaded");
    await User.updateOne({ _id: IDS.users.GRAND_HALL }, { $set: { status: "pending" } });
    assert.equal(isBookable(await load(PR.GRAND_HALL)), false, "owner account not active");
    const bookable = await filterBookable(await Provider.find().sort({ name: 1 }));
    assert.deepEqual(bookable.map((p) => p.name), ["Shahi Dawat", "Spice Garden"]);
  });

  test("pending and rejected vendors are hidden from the list, profile, packages, capacity, availability and search", async () => {
    await rejectShahiDawat();
    for (const who of [null, "host", "GRAND_HALL"]) {
      const label = who || "visitor";
      assert.deepEqual(await listNames(who), ["Grand Hall", "Spice Garden"], `${label}: list`);
      assert.deepEqual(await searchNames(who), ["Grand Hall", "Spice Garden"], `${label}: search`);
      for (const id of [PR.ELYSIAN, PR.SHAHI_DAWAT]) {
        for (const path of publicPaths(id)) {
          const res = await call(who)("GET", path);
          assert.equal(res.status, 404, `${label}: ${path}`);
          assert.equal(res.body.error.code, "PROVIDER_NOT_FOUND");
        }
        const check = await call(who)("POST", `/api/providers/${id}/capacity/check`, { date: day(5), guestCount: 100 });
        assert.equal(check.status, 404, `${label}: capacity check`);
      }
    }
    // The owner and admins still see them.
    for (const [who, id] of [["ELYSIAN", PR.ELYSIAN], ["SHAHI_DAWAT", PR.SHAHI_DAWAT], ["admin", PR.ELYSIAN], ["admin", PR.SHAHI_DAWAT]]) {
      for (const path of publicPaths(id)) assert.equal((await as(who)("GET", path)).status, 200, `${who}: ${path}`);
    }
    const own = await as("SHAHI_DAWAT")("GET", `/api/providers/${PR.SHAHI_DAWAT}`);
    assert.equal(own.body.data.credential.status, "rejected");
    assert.equal(own.body.data.credential.rejectionReason, "Expired trade license.");
    assert.ok(own.body.data.packages.length > 0, "the owner still sees their packages");
    assert.equal((await as("admin")("GET", "/api/providers")).body.count, 4, "admins list everyone");
  });

  test("an approved vendor is hidden while switched off or while the owner's account is not active", async () => {
    assert.equal((await as("SPICE_GARDEN")("PUT", `/api/providers/${PR.SPICE_GARDEN}`, { isActive: false })).status, 200);
    await User.updateOne({ _id: IDS.users.GRAND_HALL }, { $set: { status: "pending" } });
    for (const who of [null, "host"]) {
      assert.deepEqual(await listNames(who), ["Shahi Dawat"]);
      assert.deepEqual(await searchNames(who), ["Shahi Dawat"]);
      for (const id of [PR.SPICE_GARDEN, PR.GRAND_HALL]) {
        for (const path of publicPaths(id)) assert.equal((await call(who)("GET", path)).status, 404, `${who || "visitor"}: ${path}`);
      }
    }
    assert.equal((await as("SPICE_GARDEN")("GET", `/api/providers/${PR.SPICE_GARDEN}`)).status, 200, "the owner");
    assert.equal((await as("admin")("GET", `/api/providers/${PR.GRAND_HALL}/packages`)).status, 200, "an admin");
    assert.equal((await api("GET", "/api/providers?active=false")).status, 403);
    assert.equal((await as("host")("GET", "/api/providers?credentialStatus=rejected")).status, 403);
    assert.deepEqual((await as("admin")("GET", "/api/providers?active=false")).body.data.map((p) => p.name), ["Spice Garden"]);
  });

  test("revoke: the admin takes back an approval with a reason, and the vendor is hidden at once", async () => {
    // Ask every place first, so an answer kept from before the revoke would show up below.
    assert.ok((await listNames("host")).includes("Grand Hall"));
    assert.ok((await searchNames("host")).includes("Grand Hall"));
    assert.equal((await as("host")("GET", `/api/providers/${PR.GRAND_HALL}/packages`)).status, 200);

    const res = await revoke(PR.GRAND_HALL);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.credential.status, "rejected");
    assert.equal(res.body.data.credential.rejectionReason, REVOKE_REASON);
    assert.equal(res.body.data.user.status, "rejected");
    assert.ok(!/"url"|"publicId"|cloudinary/.test(JSON.stringify(res.body)), "no private document links");
    // Both statuses together, logged with the admin's id, and the vendor is told why.
    assert.equal((await Provider.findById(PR.GRAND_HALL)).credential.status, "rejected");
    assert.equal((await User.findById(IDS.users.GRAND_HALL)).status, "rejected");
    const log = await VerificationLog.findOne({ targetUser: IDS.users.GRAND_HALL });
    assert.deepEqual([log.decision, log.previousStatus, log.reason, String(log.admin)], ["rejected", "approved", REVOKE_REASON, String(ADMIN_USER.id)]);
    assert.ok((await Notification.find({ user: IDS.users.GRAND_HALL })).some((n) => n.message.includes(REVOKE_REASON)));

    for (const who of [null, "host", "SPICE_GARDEN"]) {
      assert.ok(!(await listNames(who)).includes("Grand Hall"), `${who || "visitor"}: list`);
      assert.ok(!(await searchNames(who)).includes("Grand Hall"), `${who || "visitor"}: search`);
      for (const path of publicPaths(PR.GRAND_HALL)) assert.equal((await call(who)("GET", path)).status, 404, `${who || "visitor"}: ${path}`);
    }
    const own = await as("GRAND_HALL")("GET", "/api/providers/me");
    assert.equal(own.body.data.credential.status, "rejected");
    assert.equal(own.body.data.credential.rejectionReason, REVOKE_REASON);
    assert.equal((await as("GRAND_HALL")("GET", `/api/providers/${PR.GRAND_HALL}`)).status, 200, "the owner");
    assert.equal((await as("admin")("GET", `/api/providers/${PR.GRAND_HALL}`)).status, 200, "an admin");
  });

  test("revoke: admins only, a reason of 10 to 1000 characters, approved vendors only", async () => {
    const path = `/api/admin/credentials/${PR.GRAND_HALL}/revoke`;
    assert.equal((await api("POST", path, { reason: REVOKE_REASON })).status, 401);
    for (const who of ["host", "GRAND_HALL", "SPICE_GARDEN"]) assert.equal((await revoke(PR.GRAND_HALL, undefined, who)).status, 403, who);
    for (const body of [{}, { reason: "" }, { reason: "   " }, { reason: "Too short" }, { reason: 42 }, { reason: "x".repeat(1001) }]) {
      const res = await revoke(PR.GRAND_HALL, body);
      assert.equal(res.status, 400, JSON.stringify(body).slice(0, 40));
      assert.equal(res.body.error.code, "VALIDATION_ERROR");
    }
    assert.equal((await revoke(PR.ELYSIAN)).body.error.code, "NOT_APPROVED", "a pending vendor");
    assert.equal((await revoke(MISSING_ID)).status, 404);
    assert.equal((await revoke("abc")).status, 400);
    assert.equal((await Provider.findById(PR.GRAND_HALL)).credential.status, "approved", "nothing changed");
    assert.equal(await VerificationLog.countDocuments(), 0);

    assert.equal((await revoke(PR.GRAND_HALL)).status, 200);
    const twice = await revoke(PR.GRAND_HALL);
    assert.equal(twice.status, 409);
    assert.equal(twice.body.error.code, "NOT_APPROVED");
    assert.equal(await VerificationLog.countDocuments(), 1);
  });

  test("revoke is for vendors: an approved coordinator answers 409", async () => {
    const cookie = await registerVendor("coordinator");
    const proof = await sendForm("/api/coordinator/credential", {
      fields: { proofType: "orphanage_registration" }, field: "file", bytes: PDF, type: "application/pdf", name: "registration.pdf", cookie
    });
    assert.equal(proof.status, 201);
    const id = proof.body.data._id;
    assert.equal((await admin("POST", `/api/admin/credentials/${id}/approve`)).status, 200);
    const res = await revoke(id);
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, "NOT_REVOCABLE");
  });

  test("after a revoke the vendor resubmits documents, and only a new approval shows them again", async () => {
    await revoke(PR.GRAND_HALL);
    const approveNow = await admin("POST", `/api/admin/credentials/${PR.GRAND_HALL}/approve`);
    assert.equal(approveNow.status, 409, "the #20 rule: only pending accounts can be approved");
    assert.equal(approveNow.body.error.code, "CREDENTIAL_NOT_PENDING");

    for (const type of ["trade_license", "tax_certificate", "food_safety_license"]) await uploadDocument(PR.GRAND_HALL, type, PDF);
    assert.equal((await ownerApi("POST", `/api/providers/${PR.GRAND_HALL}/documents/submit`)).status, 200);
    assert.equal((await api("GET", `/api/providers/${PR.GRAND_HALL}`)).status, 404, "still hidden while pending");

    assert.equal((await admin("POST", `/api/admin/credentials/${PR.GRAND_HALL}/approve`)).status, 200);
    assert.equal((await api("GET", `/api/providers/${PR.GRAND_HALL}`)).status, 200);
    assert.ok((await listNames(null)).includes("Grand Hall"));
    assert.ok((await searchNames(null)).includes("Grand Hall"));
  });
});

describe("location search (Nominatim, mocked)", () => {
  const place = {
    display_name: "Gulshan, Dhaka, Bangladesh",
    lat: "23.7925",
    lon: "90.4078",
    type: "suburb",
    osm_type: "relation",
    osm_id: 123,
    address: { suburb: "Gulshan", city: "Dhaka", country: "Bangladesh" }
  };

  test("returns simplified places, identifies itself to Nominatim, and caches repeats", async () => {
    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      return { ok: true, status: 200, json: async () => [place] };
    };

    const res = await api("GET", "/api/locations/search?q=Gulshan&limit=3");
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 1);
    assert.equal(res.body.source, "nominatim");
    assert.deepEqual(res.body.data[0].location, { address: place.display_name, area: "Gulshan", city: "Dhaka", lat: 23.7925, lon: 90.4078 });

    assert.equal(calls.length, 1);
    const url = new URL(calls[0].url);
    assert.equal(url.hostname, "nominatim.openstreetmap.org");
    assert.equal(url.searchParams.get("q"), "Gulshan");
    assert.equal(url.searchParams.get("limit"), "3");
    assert.equal(url.searchParams.get("countrycodes"), "bd");
    assert.match(calls[0].options.headers["User-Agent"], /UTSHOB/);

    const cached = await api("GET", "/api/locations/search?q=gulshan&limit=3");
    assert.equal(cached.body.source, "cache");
    assert.equal(calls.length, 1, "a repeated search must not call Nominatim again");
  });

  test("validates the query before calling Nominatim", async () => {
    assert.equal((await api("GET", "/api/locations/search")).status, 400);
    assert.equal((await api("GET", "/api/locations/search?q=a")).status, 400);
    assert.equal((await api("GET", "/api/locations/search?q=Banani&limit=50")).status, 400);
    assert.equal((await api("GET", "/api/locations/search?q=Banani&country=bangladesh")).status, 400);
  });

  test("an unreachable or failing Nominatim becomes a 502", async () => {
    // blockNetwork() is active: fetch throws.
    const down = await api("GET", "/api/locations/search?q=Mirpur");
    assert.equal(down.status, 502);
    assert.equal(down.body.error.code, "GEOCODER_UNAVAILABLE");

    globalThis.fetch = async () => ({ ok: false, status: 429, json: async () => ({}) });
    const limited = await api("GET", "/api/locations/search?q=Mirpur");
    assert.equal(limited.status, 502);
    assert.equal(limited.body.error.code, "GEOCODER_ERROR");
  });
});

describe("provider matching", () => {
  const search = (qs) => api("GET", `/api/search/providers?${qs}`);
  const names = (res) => res.body.data.map((p) => p.name);

  test("only approved, active providers are matched", async () => {
    const res = await search("");
    assert.equal(res.status, 200);
    assert.ok(!names(res).includes("Elysian"));
    assert.equal(res.body.count, 3);

    await ownerApi("PUT", `/api/providers/${PR.SPICE_GARDEN}`, { isActive: false });
    assert.ok(!names(await search("")).includes("Spice Garden"));
  });

  test("outside catering: venues/restaurants must allow it, and its fee is added", async () => {
    const res = await search(`date=${day(20)}&guests=200&budget=300000&outsideCatering=true`);
    assert.equal(res.status, 200);
    assert.deepEqual(names(res), ["Shahi Dawat", "Grand Hall"], "cheapest first; Spice Garden refuses outside caterers");
    const hall = res.body.data[1];
    assert.equal(hall.outsideCateringFee, 15000);
    assert.equal(hall.lowestEstimate, 165000, "Silver flat 150000 + outside catering fee 15000");
    assert.equal(res.body.data[0].lowestEstimate, 110000, "Kacchi 550 x 200");
  });

  test("guest count, category and package guest ranges", async () => {
    const res = await search("guests=60");
    assert.deepEqual(names(res).sort(), ["Shahi Dawat", "Spice Garden"], "Grand Hall needs 100+ guests");
    const shahi = res.body.data.find((p) => p.name === "Shahi Dawat");
    assert.deepEqual(shahi.matchingPackages.map((p) => p.name), ["Kacchi Biryani Feast"], "Mughlai buffet needs 100+ guests");

    const restaurants = await search("guests=60&category=restaurant");
    assert.deepEqual(names(restaurants), ["Spice Garden"]);
    assert.equal(restaurants.body.data[0].lowestEstimate, 39000, "Corporate Lunch 650 x 60");
  });

  test("budget, date, shift and area", async () => {
    assert.equal((await search("guests=200&budget=50000")).body.count, 0);
    assert.ok(!names(await search(`date=${day(10)}`)).includes("Grand Hall"), "blackout date");
    assert.ok(!names(await search(`date=${day(14)}`)).includes("Shahi Dawat"), "blackout date");
    assert.ok(!names(await search(`date=${day(20)}&shift=morning`)).includes("Spice Garden"), "morning shift closed");
    const banani = await search("area=banani");
    assert.deepEqual(names(banani), ["Spice Garden"]);
    assert.deepEqual((await search(`date=${day(20)}&shift=evening`)).body.data[0].availableShifts, ["evening"]);
  });

  test("validates every filter", async () => {
    assert.equal((await search("budget=100000")).status, 400, "budget needs guests");
    assert.equal((await search("date=2000-01-01")).status, 400);
    assert.equal((await search("shift=evening")).status, 400, "shift needs a date");
    assert.equal((await search("category=florist")).status, 400);
    assert.equal((await search("guests=0")).status, 400);
    assert.equal((await search("guests=10&budget=abc")).status, 400);
    assert.equal((await search("outsideCatering=maybe")).status, 400);
    assert.equal((await search("area=a")).status, 400);
  });

  test("caps results at 10 per category and groups by category", async () => {
    const originals = await Provider.find({ "credential.status": "approved", isActive: true, category: "venue" }).lean();
    const template = originals[0];
    const extras = [];
    for (let i = 0; i < 12; i++) {
      extras.push({
        ...template,
        _id: new mongoose.Types.ObjectId(),
        owner: new mongoose.Types.ObjectId(),
        name: `Extra Venue ${String(i).padStart(2, "0")}`,
        email: `extra.venue.${i}@example.com`,
        seedKey: undefined,
        notifications: [],
        credential: { status: "approved", documents: [] },
        packages: [{ name: "Pkg", pricingType: "flat", price: 50000 + i, minGuests: 1, maxGuests: 1000, inclusions: ["Hall"], isActive: true }]
      });
    }
    await Provider.insertMany(extras);
    await User.insertMany(extras.map((p, i) => ({
      _id: p.owner,
      name: `Extra Venue Owner ${i}`,
      email: `extra.venue.owner.${i}@example.com`,
      passwordHash: "hash",
      role: "vendor",
      status: "active"
    })));

    const res = await search("category=venue&guestCount=100&date=" + day(20));
    assert.equal(res.status, 200);
    assert.ok(Array.isArray(res.body.results.venue));
    assert.equal(res.body.results.venue.length, 10);
    assert.ok(res.body.count <= 10);
    assert.equal(res.body.criteria.guestCount, 100);
    assert.equal(res.body.criteria.category, "venue");
  });

  test("preferences are validated and affect ranking using existing provider fields", async () => {
    assert.equal((await search('guestCount=60&preferences=not-json')).status, 400);
    assert.equal((await search('guestCount=60&preferences={"halal":"yes"}')).status, 400);
    assert.equal((await search('guestCount=60&preferences={"unknown":true}')).status, 400);

    await Provider.updateOne({ _id: PR.SHAHI_DAWAT }, { $set: { description: "Traditional halal Mughlai catering." } });
    await Provider.updateOne({ _id: PR.SPICE_GARDEN }, { $set: { description: "Family restaurant." } });

    const res = await search(`guestCount=60&category=restaurant,caterer&preferences=${encodeURIComponent(JSON.stringify({ halal: true }))}`);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.results.caterer.map((p) => p.name), ["Shahi Dawat"]);
    assert.equal(res.body.results.caterer[0].matchScore, 1);
    assert.deepEqual(res.body.results.caterer[0].matchedPreferences, ["halal"]);
    assert.equal(res.body.results.restaurant[0].matchScore, 0);
  });

  test("preference text matching uses whole words and ignores negation", async () => {
    // "ac" must not match inside package/place/space, but must match AC / air conditioned.
    await Provider.updateOne({ _id: PR.GRAND_HALL }, { $set: { description: "Spacious palace with premium package space." } });
    await Provider.updateOne({ _id: PR.SHAHI_DAWAT }, { $set: { description: "Air conditioned catering setup with AC hall." } });
    let res = await search(`guestCount=200&category=venue,caterer&preferences=${encodeURIComponent(JSON.stringify({ ac: true }))}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.results.venue[0].matchScore, 0);
    assert.deepEqual(res.body.results.venue[0].matchedPreferences, []);
    assert.equal(res.body.results.caterer[0].matchScore, 1);
    assert.deepEqual(res.body.results.caterer[0].matchedPreferences, ["ac"]);

    // "veg" inside "vegan" must not count as vegetarian; explicit vegetarian does.
    await Provider.updateOne({ _id: PR.SHAHI_DAWAT }, { $set: { description: "Vegan menu options." } });
    await Provider.updateOne({ _id: PR.SPICE_GARDEN }, { $set: { description: "Vegetarian friendly family restaurant." } });
    res = await search(`guestCount=60&category=restaurant,caterer&preferences=${encodeURIComponent(JSON.stringify({ vegetarian: true }))}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.results.caterer[0].name, "Shahi Dawat");
    assert.equal(res.body.results.caterer[0].matchScore, 0);
    assert.equal(res.body.results.restaurant[0].name, "Spice Garden");
    assert.equal(res.body.results.restaurant[0].matchScore, 1);

    // Negated phrase does not score.
    await Provider.updateOne({ _id: PR.SPICE_GARDEN }, { $set: { description: "Family restaurant with no parking available." } });
    res = await search(`guestCount=60&category=restaurant&preferences=${encodeURIComponent(JSON.stringify({ parking: true }))}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.results.restaurant[0].matchScore, 0);
  });

  test("text-only false preference does not match missing words and ac aliases do not double-score", async () => {
    await Provider.updateOne({ _id: PR.SPICE_GARDEN }, { $set: { description: "Simple family restaurant." } });
    let res = await search(`guestCount=60&category=restaurant&preferences=${encodeURIComponent(JSON.stringify({ halal: false, wifi: false }))}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.results.restaurant[0].matchScore, 0);
    assert.deepEqual(res.body.results.restaurant[0].matchedPreferences, []);

    await Provider.updateOne({ _id: PR.SPICE_GARDEN }, { $set: { description: "Air conditioned restaurant." } });
    res = await search(`guestCount=60&category=restaurant&preferences=${encodeURIComponent(JSON.stringify({ ac: true, airConditioning: true }))}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.results.restaurant[0].matchScore, 1);
    assert.deepEqual(res.body.results.restaurant[0].matchedPreferences, ["ac"]);
  });

  test("structured preference field is authoritative and ranks over text-only absence", async () => {
    // outsideCatering is the only structured preference field on Provider.
    await Provider.updateOne({ _id: PR.GRAND_HALL }, { $set: { outsideCatering: { allowed: true, fee: 0 } } });
    await Provider.updateOne({ _id: PR.SPICE_GARDEN }, { $set: { outsideCatering: { allowed: false, fee: 0 }, description: "Restaurant mentions outside catering in text." } });
    const res = await search(`guestCount=120&category=venue,restaurant&preferences=${encodeURIComponent(JSON.stringify({ outsideCatering: false }))}`);
    assert.equal(res.status, 200);
    // Grand Hall allows outside catering, so it should NOT match wanted=false.
    const venue = res.body.results.venue[0];
    const restaurant = res.body.results.restaurant[0];
    assert.ok(venue, "venue result expected");
    assert.ok(restaurant, "restaurant result expected");
    // outsideCatering is a hard/rule-style preference and not added to ranking score.
    assert.equal(venue.matchScore, 0);
    assert.equal(restaurant.matchScore, 0);
    assert.deepEqual(venue.matchedPreferences, []);
    assert.deepEqual(restaurant.matchedPreferences, []);
  });

  test("returns helpful no-match reasons instead of an error", async () => {
    const budget = await search(`date=${day(20)}&guestCount=200&budget=1000&category=venue`);
    assert.equal(budget.status, 200);
    assert.deepEqual(budget.body.results.venue, []);
    assert.ok(budget.body.noMatchReasons.venue.includes("OVER_BUDGET"));

    const capacity = await search(`date=${day(20)}&guestCount=5000&category=venue`);
    assert.equal(capacity.status, 200);
    assert.deepEqual(capacity.body.results.venue, []);
    assert.ok(capacity.body.noMatchReasons.venue.includes("CAPACITY_TOO_SMALL"));

    const unavailable = await search(`date=${day(10)}&guestCount=200&category=venue`);
    assert.equal(unavailable.status, 200);
    assert.deepEqual(unavailable.body.results.venue, []);
    assert.ok(unavailable.body.noMatchReasons.venue.includes("UNAVAILABLE_ON_DATE"));

    const outside = await search(`date=${day(20)}&guestCount=60&category=restaurant&preferences=${encodeURIComponent(JSON.stringify({ outsideCatering: true }))}`);
    assert.equal(outside.status, 200);
    assert.deepEqual(outside.body.results.restaurant, []);
    assert.ok(outside.body.noMatchReasons.restaurant.includes("OUTSIDE_CATERING_NOT_ALLOWED"));
  });

  test("accepts location and geocodes it with Nominatim (mocked)", async () => {
    const calls = [];
    globalThis.fetch = async (url, options) => {
      calls.push({ url: String(url), options });
      return {
        ok: true,
        status: 200,
        json: async () => [{
          display_name: "Gulshan, Dhaka, Bangladesh",
          lat: "23.7925",
          lon: "90.4078",
          type: "suburb",
          osm_type: "relation",
          osm_id: 123,
          address: { suburb: "Gulshan", city: "Dhaka" }
        }]
      };
    };

    const res = await search(`location=Gulshan&category=venue&guestCount=200&date=${day(20)}`);
    assert.equal(res.status, 200);
    assert.equal(res.body.location.displayName, "Gulshan, Dhaka, Bangladesh");
    assert.equal(res.body.criteria.location, "Gulshan");
    assert.equal(calls.length, 1);
    assert.match(calls[0].options.headers["User-Agent"], /UTSHOB/);
    assert.ok(res.body.results.venue[0].distanceKm !== undefined);
  });
});

// Pause both writes after their reads/validation, making stale-revision races deterministic.
async function raceWrites(operations) {
  const original = Provider.prototype.save;
  let arrivals = 0;
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  Provider.prototype.save = async function (...args) {
    if (++arrivals <= 2) {
      if (arrivals === 2) release();
      await gate;
    }
    return original.apply(this, args);
  };
  try { return await Promise.all(operations.map((operation) => operation())); }
  finally { Provider.prototype.save = original; }
}

describe("review regressions", () => {
  test("maximum length reviews retain full detail and cap notifications atomically", async () => {
    for (const decision of ["approve", "reject"]) {
      await Provider.updateOne({ _id: PR.ELYSIAN }, { $set: {
        "credential.status": "pending",
        notifications: Array.from({ length: 100 }, () => ({ type: "system", title: "Old", message: "Old" }))
      } });
      const text = "x".repeat(1000);
      const result = await admin("POST", `/api/admin/credentials/${PR.ELYSIAN}/${decision}`, decision === "approve" ? { note: text } : { reason: text });
      assert.equal(result.status, 200);
      const saved = await Provider.findById(PR.ELYSIAN);
      assert.equal(saved.notifications.length, 100);
      assert.equal(saved.notifications.at(-1).message.length, 1000);
      assert.equal(decision === "approve" ? saved.credential.reviewNote : saved.credential.rejectionReason, text);
    }
  });

  test("concurrent package creates and renames retain case-insensitive uniqueness", async () => {
    const path = `/api/providers/${PR.GRAND_HALL}/packages`;
    const results = await raceWrites(["Unique", "UNIQUE"].map((name) => () => ownerApi("POST", path, { name, pricingType: "flat", price: 1, inclusions: ["Hall"] })));
    assert.deepEqual(results.map((r) => r.status).sort(), [201, 409]);
    assert.equal(results.find((r) => r.status === 409).body.error.code, "PACKAGE_NAME_TAKEN");
    const saved = await Provider.findById(PR.GRAND_HALL);
    const renames = await raceWrites(saved.packages.slice(0, 2).map((pkg) => () => ownerApi("PUT", `${path}/${pkg._id}`, { name: "Same rename" })));
    assert.deepEqual(renames.map((r) => r.status).sort(), [200, 409]);
    assert.equal(renames.find((r) => r.status === 409).body.error.code, "PACKAGE_NAME_TAKEN");
  });

  test("capacity and package writers revalidate their shared revision", async () => {
    const created = await newProvider({ capacity: { minGuests: 1, maxGuests: 500 } });
    const path = `/api/providers/${created.body.data._id}`;
    const results = await raceWrites([
      () => ownerApi("PUT", `${path}/capacity`, { maxGuests: 100 }),
      () => ownerApi("POST", `${path}/packages`, { name: "Large", pricingType: "flat", price: 1, maxGuests: 200, inclusions: ["Hall"] })
    ]);
    assert.equal(results.filter((r) => r.status === 409).length, 1);
    const saved = await Provider.findById(created.body.data._id);
    assert.ok(saved.packages.every((p) => !p.isActive || (p.maxGuests ?? p.minGuests) <= saved.capacity.maxGuests));
  });

  test("concurrent changes to different shifts cannot introduce overlap", async () => {
    const path = `/api/providers/${PR.GRAND_HALL}/availability/shifts`;
    const results = await raceWrites([
      () => ownerApi("PUT", `${path}/morning`, { endTime: "12:45" }),
      () => ownerApi("PUT", `${path}/afternoon`, { startTime: "12:30" })
    ]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    assert.equal(results.find((r) => r.status === 409).body.error.code, "SHIFT_OVERLAP");
  });

  test("numeric overflow is rejected for price and outside catering fee", async () => {
    assert.equal((await ownerApi("POST", `/api/providers/${PR.GRAND_HALL}/packages`, undefined,
      { raw: '{"name":"Overflow","pricingType":"flat","price":1e400}' })).status, 400);
    assert.equal((await ownerApi("PUT", `/api/providers/${PR.GRAND_HALL}`, undefined,
      { raw: '{"outsideCatering":{"fee":1e400}}' })).status, 400);
  });

  test("unspecified guests respect provider minimum and exclude impossible packages", async () => {
    await Provider.updateOne({ _id: PR.GRAND_HALL }, { $set: { "capacity.minGuests": 100, packages: [
      { name: "Fits", pricingType: "per_guest", price: 10, minGuests: 1, maxGuests: 200 },
      { name: "Too small", pricingType: "flat", price: 10, minGuests: 1, maxGuests: 50 }
    ] } });
    const result = await api("GET", "/api/search/providers");
    const hall = result.body.data.find((p) => p._id === PR.GRAND_HALL);
    assert.deepEqual(hall.matchingPackages.map((p) => p.name), ["Fits"]);
    assert.equal(hall.lowestEstimate, 1000);
  });

  test("concurrent uncached geocoding starts are spaced and cached hits bypass the queue", async () => {
    const starts = [];
    globalThis.fetch = async () => { starts.push(performance.now()); return { ok: true, json: async () => [] }; };
    await api("GET", "/api/locations/search?q=Cached");
    const requests = ["First", "Second", "Third"].map((q) => api("GET", `/api/locations/search?q=${q}`));
    assert.equal((await api("GET", "/api/locations/search?q=Cached")).body.source, "cache");
    await Promise.all(requests);
    assert.equal(starts.length, 4);
    for (let i = 1; i < starts.length; i++) assert.ok(starts[i] - starts[i - 1] >= 1000);
  });
});

describe("event provider search for hosts (#98, Nominatim mocked)", () => {
  const { eventSearches, SEARCH_LIMIT_PER_MINUTE } = require("../routes/api/providerRoutes");
  const GULSHAN = { display_name: "Gulshan, Dhaka, Bangladesh", lat: "23.7925", lon: "90.4078", type: "suburb", address: { suburb: "Gulshan", city: "Dhaka" } };
  const full = (extra = "") => `location=Gulshan&date=${day(20)}&guestCount=100&budget=300000${extra}`;
  const search = (qs, who = "host") => (who ? as(who) : api)("GET", `/api/search/event-providers?${qs}`);
  let geocodeCalls;
  // Nominatim answers with `places` (Gulshan by default); counts every call.
  const mockNominatim = (places = [GULSHAN]) => {
    geocodeCalls = 0;
    globalThis.fetch = async () => { geocodeCalls += 1; return { ok: true, status: 200, json: async () => places }; };
  };

  beforeEach(() => {
    eventSearches.resetAll();
    mockNominatim();
  });

  test("needs a logged-in host: 401 logged out, 403 for other roles", async () => {
    const out = await search(full(), null);
    assert.equal(out.status, 401);
    assert.deepEqual(out.body, { success: false, error: { code: "AUTH_REQUIRED", message: "Log in to continue." } });
    for (const who of ["GRAND_HALL", "admin"]) {
      const res = await search(full(), who);
      assert.equal(res.status, 403, who);
      assert.equal(res.body.error.code, "FORBIDDEN");
    }
    assert.equal(geocodeCalls, 0, "Nominatim is never called for a refused request");
  });

  test("a host gets matches near the location, grouped by category", async () => {
    const res = await search(full());
    assert.equal(res.status, 200);
    assert.equal(res.body.location.displayName, "Gulshan, Dhaka, Bangladesh");
    assert.equal(res.body.criteria.radiusKm, 25);
    assert.equal(res.body.criteria.guestCount, 100);
    assert.deepEqual(Object.keys(res.body.results).sort(), ["caterer", "event_planner", "restaurant", "venue"]);
    assert.deepEqual(res.body.results.venue.map((p) => p.name), ["Grand Hall"]);
    assert.deepEqual(res.body.results.caterer.map((p) => p.name), ["Shahi Dawat"]);
    for (const p of res.body.data) assert.ok(p.distanceKm <= 25, p.name);
    assert.deepEqual(res.body.noMatchReasons.event_planner, ["NO_MATCHING_PROVIDERS"], "Elysian is not approved");
    assert.equal(geocodeCalls, 1);
  });

  test("radiusKm leaves out farther providers with OUT_OF_RANGE", async () => {
    // Shahi Dawat (Lalbagh) is about 8 km from Gulshan; Grand Hall is in Gulshan.
    const near = await search(full("&radiusKm=5"));
    assert.equal(near.status, 200);
    assert.equal(near.body.criteria.radiusKm, 5);
    assert.deepEqual(near.body.results.caterer, []);
    assert.deepEqual(near.body.noMatchReasons.caterer, ["OUT_OF_RANGE"]);
    assert.deepEqual(near.body.results.venue.map((p) => p.name), ["Grand Hall"]);

    const wide = await search(full("&radiusKm=10&category=caterer"));
    assert.deepEqual(wide.body.results.caterer.map((p) => p.name), ["Shahi Dawat"]);

    // A provider with no coordinates can't be shown to be in range.
    await Provider.updateOne({ _id: PR.SHAHI_DAWAT }, { $set: { "location.lat": null, "location.lon": null } });
    const unknown = await search(full("&category=caterer"));
    assert.deepEqual(unknown.body.noMatchReasons.caterer, ["OUT_OF_RANGE"]);
  });

  test("a location Nominatim can't find is a 404 LOCATION_NOT_FOUND", async () => {
    mockNominatim([]);
    const res = await search(full().replace("Gulshan", "Nowhereville"));
    assert.equal(res.status, 404);
    assert.equal(res.body.success, false);
    assert.equal(res.body.error.code, "LOCATION_NOT_FOUND");
    assert.match(res.body.error.message, /Nowhereville/);
  });

  test("location, date, guestCount and budget are required and checked before Nominatim", async () => {
    const date = day(20);
    const cases = [
      [`date=${date}&guestCount=100&budget=300000`, /^location is required/],
      [`location=G&date=${date}&guestCount=100&budget=300000`, /^location must be at least 2/],
      ["location=Gulshan&guestCount=100&budget=300000", /^date is required/],
      [`location=Gulshan&date=${day(-1)}&guestCount=100&budget=300000`, /^date cannot be in the past/],
      [`location=Gulshan&date=${date}&budget=300000`, /^guestCount is required/],
      [`location=Gulshan&date=${date}&guests=100&budget=300000`, /^guestCount is required/],
      [`location=Gulshan&date=${date}&guestCount=2.5&budget=300000`, /^guestCount must be a whole number/],
      [`location=Gulshan&date=${date}&guestCount=100`, /^budget is required/],
      [`location=Gulshan&date=${date}&guestCount=100&budget=0`, /^budget must be a number greater than 0/],
      [full("&radiusKm=0"), /^radiusKm must be a number greater than 0/],
      [full("&radiusKm=far"), /^radiusKm must be a number greater than 0/],
      [full("&category=florist"), /^category must be one of/],
      [full("&preferences=%7B%22jacuzzi%22%3Atrue%7D"), /^preferences\.jacuzzi is not supported/]
    ];
    for (const [qs, message] of cases) {
      const res = await search(qs);
      assert.equal(res.status, 400, qs);
      assert.equal(res.body.error.code, "VALIDATION_ERROR", qs);
      assert.match(res.body.error.message, message, qs);
    }
    assert.equal(geocodeCalls, 0);
  });

  test(`limits each host to ${SEARCH_LIMIT_PER_MINUTE} searches a minute`, async () => {
    for (let i = 0; i < SEARCH_LIMIT_PER_MINUTE; i++) assert.equal((await search(full())).status, 200, `search ${i + 1}`);
    const limited = await search(full());
    assert.equal(limited.status, 429);
    assert.equal(limited.body.error.code, "TOO_MANY_SEARCHES");
    assert.equal(geocodeCalls, 1, "repeats come from the location cache");
  });

  test("the public browse search is unchanged: no login and no required fields", async () => {
    const res = await api("GET", "/api/search/providers");
    assert.equal(res.status, 200);
    assert.equal(res.body.count, 3);
  });

  test("search results carry the first profile photo url for the vendor card, never its Cloudinary id", async () => {
    await Provider.updateOne({ _id: PR.GRAND_HALL }, { $set: { photos: [
      { url: "https://res.cloudinary.com/demo/image/upload/hall-front.jpg", publicId: "utshob/hall-front" },
      { url: "https://res.cloudinary.com/demo/image/upload/hall-stage.jpg", publicId: "utshob/hall-stage" }
    ] } });
    const res = await api("GET", "/api/search/providers");
    const hall = res.body.data.find((p) => p._id === PR.GRAND_HALL);
    assert.equal(hall.photo, "https://res.cloudinary.com/demo/image/upload/hall-front.jpg");
    assert.ok(!JSON.stringify(res.body).includes("utshob/hall-front"), "the Cloudinary id is never sent");
    assert.ok(res.body.data.filter((p) => p._id !== PR.GRAND_HALL).every((p) => p.photo === null), "no photo -> null");
  });
});
