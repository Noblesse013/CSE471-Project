const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Provider = require("../models/Provider");
const User = require("../models/User");
const { filterBookable } = require("../middleware/providerAccess");
const { buildVendors, seedMoreVendors, removeMoreVendors } = require("../scripts/seedMoreVendors");

const PUBLIC = path.join(__dirname, "..", "..", "frontend", "public");
const CREDITS = fs.readFileSync(path.join(__dirname, "..", "..", "frontend", "src", "lib", "vendorPhotoCredits.js"), "utf8");
let mongod;
const quiet = () => {};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_more_vendors_test" });
});

after(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

test("36 vendors, 12 of each type, every one valid for the Provider model", async () => {
  const { providers, users } = buildVendors();
  assert.equal(providers.length, 36);
  for (const category of ["venue", "restaurant", "caterer"]) assert.equal(providers.filter((p) => p.category === category).length, 12);
  assert.equal(new Set(providers.map((p) => p.email)).size, 36);
  assert.equal(users.length, 36);
  for (const p of providers) {
    await new Provider(p).validate();
    assert.ok(p.photos.length >= 3 && p.photos.length <= 6, p.name);
    for (const pkg of p.packages) assert.ok(pkg.maxGuests <= p.capacity.maxGuests && pkg.minGuests >= p.capacity.minGuests, `${p.name}: ${pkg.name}`);
    if (p.category === "caterer") assert.equal(p.outsideCatering.allowed, false);
  }
});

test("every photo file exists, and every Commons photo has its credit", () => {
  for (const p of buildVendors().providers) {
    for (const { url } of p.photos) {
      assert.ok(fs.existsSync(path.join(PUBLIC, url)), url);
      if (url.startsWith("/images/vendors/")) assert.ok(CREDITS.includes(`"${url}"`), `no credit for ${url}`);
    }
  }
});

test("the seed adds bookable vendors once, and --remove takes away only its own", async () => {
  const other = await Provider.create({ name: "Someone Else", category: "venue", email: "other@example.com", owner: new mongoose.Types.ObjectId() });
  const first = await seedMoreVendors({ log: quiet });
  assert.equal(first.providers.inserted, 36);
  const again = await seedMoreVendors({ log: quiet });
  assert.deepEqual([again.providers.inserted, again.providers.skipped], [0, 36]);
  const seeded = await Provider.find({ seedKey: /^more-vendors-/ }).populate("owner", "status");
  assert.equal((await filterBookable(seeded)).length, 36);

  // The vendors page asks for up to 50 a type, so all 12 of each show; the default stays 10.
  const app = require("../app");
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  const base = `http://127.0.0.1:${server.address().port}/api/search/providers?category=venue`;
  const count = async (url) => (await (await fetch(url)).json()).data.length;
  try {
    assert.equal(await count(base), 10);
    assert.equal(await count(`${base}&limit=50`), 12);
    assert.equal((await fetch(`${base}&limit=51`)).status, 400);
  } finally {
    server.close();
  }

  assert.deepEqual(await removeMoreVendors({ log: quiet }), { providers: 36, users: 36 });
  assert.equal(await Provider.countDocuments({ seedKey: /^more-vendors-/ }), 0);
  assert.ok(await Provider.findById(other._id));
  assert.equal(await User.countDocuments({ email: /@.*\.example\.com$/, role: "vendor" }), 0);
});
