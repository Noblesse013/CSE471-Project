const { test, before, after, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const User = require("../models/User");
const Provider = require("../models/Provider");
const Event = require("../models/Event");
const Booking = require("../models/Booking");
const { hashPassword } = require("../utils/password");
const { COOKIE_NAME } = require("../middleware/session");
const { todayInDhaka, addDays } = require("../utils/availability");
const { slugify, providerSlugBase, firstFreeSlug, fitsBase, isSlug, bookingReference, readReference, REFERENCE_LETTERS } = require("../utils/slugs");
const { assignReadableIds } = require("../scripts/assignReadableIds");

// Readable ids: vendor profile slugs (/vendors/<slug>) and booking references (BK-2026-7F3K9Q).
// Only the local in-memory database is used; nothing external is called.
const PASSWORD = "password123";
const DAY = addDays(todayInDhaka(), 30);

let mongod;
let server;
let base;
const users = {};
const cookies = {};

async function login(email) {
  const res = await fetch(`${base}/api/auth/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: PASSWORD })
  });
  assert.equal(res.status, 200, `login as ${email}`);
  return new RegExp(`${COOKIE_NAME}=([^;]*)`).exec(res.headers.get("set-cookie"))[1];
}

async function call(method, path, who, body) {
  const headers = {};
  if (who) headers.Cookie = `${COOKIE_NAME}=${cookies[who]}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(base + path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}

let vendorCount = 0;
async function makeVendor(name, fields = {}) {
  vendorCount += 1;
  const owner = await User.create({ name: `Vendor ${vendorCount}`, email: `v${vendorCount}@ids.example.com`, passwordHash: users.hash, role: "vendor", status: "active" });
  const provider = await Provider.create({
    owner: owner._id,
    name,
    category: "venue",
    email: `biz${vendorCount}@ids.example.com`,
    location: { city: "Dhaka" },
    capacity: { minGuests: 10, maxGuests: 500 },
    packages: [{ name: "Gold", pricingType: "per_guest", price: 400, minGuests: 50, maxGuests: 400 }],
    credential: { status: "approved" },
    ...fields
  });
  return { owner, provider };
}

before(async () => {
  for (const key of ["NODE_ENV", "TELEGRAM_BOT_TOKEN"]) delete process.env[key];
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_readable_ids_test" });
  await Promise.all([Provider.syncIndexes(), Booking.syncIndexes()]);
  users.hash = await hashPassword(PASSWORD);
  for (const key of ["host", "otherHost"]) {
    users[key] = await User.create({ name: `H ${key}`, email: `${key.toLowerCase()}@ids.example.com`, passwordHash: users.hash, role: "host", status: "active" });
  }
  const app = require("../app");
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  for (const key of ["host", "otherHost"]) cookies[key] = await login(users[key].email);
});

after(async () => {
  if (server) server.close();
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("slug rules", () => {
  test("names become lowercase words joined by hyphens", () => {
    assert.equal(slugify("Bagan Bilash & Café"), "bagan-bilash-and-cafe");
    assert.equal(slugify("  Nando's — Gulshan 2  "), "nandos-gulshan-2");
    assert.equal(slugify("বিয়ে বাড়ি"), "", "Bangla letters are dropped");
    const long = slugify("The Very Long Name Of A Wonderful Convention Centre And Banquet Hall In Old Dhaka");
    assert.ok(long.length <= 60 && !long.endsWith("-"), long);
    assert.ok("the-very-long-name-of-a-wonderful-convention-centre-and-banquet-hall".startsWith(long), "cut at a word break");
  });

  test("the city is added unless the name already says it; odd names get a safe slug", () => {
    assert.equal(providerSlugBase({ name: "Shapla Convention Hall", city: "Dhaka" }), "shapla-convention-hall-dhaka");
    assert.equal(providerSlugBase({ name: "Dhaka Regency", city: "Dhaka" }), "dhaka-regency");
    assert.equal(providerSlugBase({ name: "Grand Hall", city: "" }), "grand-hall");
    assert.equal(providerSlugBase({ name: "শাপলা হল", city: "", id: "665f00000000000000abc123" }), "vendor-abc123");
    assert.equal(providerSlugBase({ name: "Search", city: "" }), "search-vendor", "a word the site's addresses use");
    assert.equal(providerSlugBase({ name: "aaaaaaaaaaaaaaaaaaaaaaaa", city: "" }), "aaaaaaaaaaaaaaaaaaaaaaaa-vendor", "never looks like an id");
  });

  test("clashes get a number; a slug fits its base with or without one", () => {
    assert.equal(firstFreeSlug("grand-hall", new Set()), "grand-hall");
    assert.equal(firstFreeSlug("grand-hall", new Set(["grand-hall", "grand-hall-2"])), "grand-hall-3");
    assert.equal(fitsBase("grand-hall-4", "grand-hall"), true);
    assert.equal(fitsBase("grand-hall-annex", "grand-hall"), false);
    assert.equal(isSlug("grand-hall-dhaka"), true);
    assert.equal(isSlug("665f00000000000000abc123"), false);
    assert.equal(isSlug("Grand Hall"), false);
  });

  test("booking references are BK-<year>-<6 letters> with no look-alike characters", () => {
    const ref = bookingReference(new Date("2026-12-26T10:00:00Z"));
    assert.match(ref, /^BK-2026-[2-9A-Z]{6}$/);
    for (const ch of ref.slice(8)) assert.ok(REFERENCE_LETTERS.includes(ch), ch);
    for (const ch of "01OILS5") assert.ok(!REFERENCE_LETTERS.includes(ch), ch);
    assert.equal(readReference(` ${ref.toLowerCase()} `), ref);
    assert.equal(readReference("BK-2026-12345"), null);
    assert.equal(readReference(42), null);
  });
});

describe("vendor profile addresses", () => {
  test("a new profile gets a slug, and a second one with the same name gets -2", async () => {
    const a = await makeVendor("Shapla Convention Hall");
    const b = await makeVendor("Shapla Convention Hall");
    assert.equal(a.provider.slug, "shapla-convention-hall-dhaka");
    assert.equal(b.provider.slug, "shapla-convention-hall-dhaka-2");
  });

  test("the profile opens by slug, and by id as before", async () => {
    const { provider } = await makeVendor("Bagan Bilash");
    const bySlug = await call("GET", "/api/providers/bagan-bilash-dhaka");
    assert.equal(bySlug.status, 200);
    assert.equal(bySlug.body.data._id, String(provider._id));
    assert.equal(bySlug.body.data.slug, "bagan-bilash-dhaka");
    assert.equal((await call("GET", `/api/providers/${provider._id}`)).body.data.slug, "bagan-bilash-dhaka");
    assert.equal((await call("GET", "/api/providers/BAGAN-BILASH-DHAKA")).status, 200, "case does not matter");
    assert.equal((await call("GET", "/api/providers/bagan-bilash-dhaka/packages")).status, 200, "the other read routes too");
  });

  test("an unknown slug is 404, and a hidden profile stays hidden by slug", async () => {
    assert.equal((await call("GET", "/api/providers/no-such-vendor")).status, 404);
    await makeVendor("Quiet Garden", { credential: { status: "pending" } });
    const res = await call("GET", "/api/providers/quiet-garden-dhaka", "host");
    assert.equal(res.status, 404);
    assert.equal(res.body.error.code, "PROVIDER_NOT_FOUND");
  });

  test("a rename gives a new slug, and the old one still opens the profile", async () => {
    const { owner, provider } = await makeVendor("Old Name Hall");
    cookies.renamer = await login(owner.email);
    const res = await call("PUT", "/api/providers/old-name-hall-dhaka", "renamer", { name: "New Name Hall" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.slug, "new-name-hall-dhaka");
    assert.deepEqual(res.body.data.previousSlugs, ["old-name-hall-dhaka"]);
    const old = await call("GET", "/api/providers/old-name-hall-dhaka");
    assert.equal(old.status, 200);
    assert.equal(old.body.data.slug, "new-name-hall-dhaka", "the page can move to the new address");
    // Nobody else can take the old slug.
    const copy = await makeVendor("Old Name Hall");
    assert.equal(copy.provider.slug, "old-name-hall-dhaka-2");
    // Renaming back takes the old slug again.
    const back = await call("PUT", `/api/providers/${provider._id}`, "renamer", { name: "Old Name Hall" });
    assert.equal(back.body.data.slug, "old-name-hall-dhaka");
    assert.deepEqual(back.body.data.previousSlugs, ["new-name-hall-dhaka"]);
  });

  test("other saves leave the slug alone, and the body cannot set one", async () => {
    const { owner, provider } = await makeVendor("Steady Hall");
    cookies.steady = await login(owner.email);
    const res = await call("PUT", `/api/providers/${provider._id}`, "steady", { description: "Lovely.", slug: "hijack" });
    assert.ok([200, 400].includes(res.status), JSON.stringify(res.body));
    assert.equal((await Provider.findById(provider._id)).slug, "steady-hall-dhaka");
  });

  test("vendor search results carry the slug", async () => {
    await makeVendor("Search Card Hall");
    const res = await call("GET", "/api/search/providers?limit=50");
    assert.equal(res.status, 200);
    const card = res.body.data.find((p) => p.name === "Search Card Hall");
    assert.equal(card.slug, "search-card-hall-dhaka");
  });
});

describe("booking references", () => {
  test("a new booking gets a reference, and opens by it for the people it belongs to", async () => {
    const { provider } = await makeVendor("Booking Ref Hall");
    const event = await Event.create({
      owner: users.host._id, title: "Ref Wedding", eventType: "wedding", eventDate: new Date(`${DAY}T18:00:00+06:00`), division: "Dhaka",
      venue: "TBD", guestCount: 200, budget: 500000, organizers: ["H host"]
    });
    const made = await call("POST", "/api/bookings", "host", {
      eventId: String(event._id), providerId: String(provider._id), packageId: String(provider.packages[0]._id), date: DAY, shift: "evening", guestCount: 100
    });
    assert.equal(made.status, 201, JSON.stringify(made.body));
    const { reference, id } = made.body.data;
    assert.match(reference, /^BK-\d{4}-[2-9A-Z]{6}$/);
    assert.equal(made.body.data.provider.slug, "booking-ref-hall-dhaka");

    const byRef = await call("GET", `/api/bookings/${reference.toLowerCase()}`, "host");
    assert.equal(byRef.status, 200);
    assert.equal(byRef.body.data.id, id);
    assert.equal((await call("GET", `/api/bookings/${reference}`, "otherHost")).status, 404, "another host cannot open it");
    assert.equal((await call("GET", "/api/bookings/BK-2026-AAAAAA", "host")).status, 404);
  });
});

describe("filling in older records (scripts/assignReadableIds.js)", () => {
  test("gives slugs and references to records made without them, oldest first, and is safe to run again", async () => {
    const { owner } = await makeVendor("Placeholder");
    const older = new mongoose.Types.ObjectId();
    const newer = new mongoose.Types.ObjectId();
    // Written around save(), the way the seed scripts and older data do.
    await Provider.collection.insertMany([
      { _id: newer, owner: new mongoose.Types.ObjectId(), name: "Twin Hall", category: "venue", email: "twin2@ids.example.com", location: { city: "Sylhet" }, createdAt: new Date("2025-02-01") },
      { _id: older, owner: new mongoose.Types.ObjectId(), name: "Twin Hall", category: "venue", email: "twin1@ids.example.com", location: { city: "Sylhet" }, createdAt: new Date("2025-01-01") }
    ]);
    const bookingId = new mongoose.Types.ObjectId();
    await Booking.collection.insertOne({ _id: bookingId, host: users.host._id, provider: owner._id, event: owner._id, category: "venue", date: DAY, shift: "evening", guestCount: 10, price: 1000, status: "pending", createdAt: new Date("2025-03-01") });

    const quiet = () => {};
    assert.deepEqual(await assignReadableIds({ dryRun: true, log: quiet }), { providers: 2, bookings: 1, accounts: 0 });
    const first = await assignReadableIds({ log: quiet });
    assert.equal(first.providers, 2);
    assert.ok(first.bookings >= 1);
    assert.equal((await Provider.findById(older)).slug, "twin-hall-sylhet");
    assert.equal((await Provider.findById(newer)).slug, "twin-hall-sylhet-2");
    assert.match((await Booking.findById(bookingId)).reference, /^BK-2025-[2-9A-Z]{6}$/);
    assert.deepEqual(await assignReadableIds({ log: quiet }), { providers: 0, bookings: 0, accounts: 0 });
  });
});
