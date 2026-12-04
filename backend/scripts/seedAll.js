// ONE command that fills the database with demo data for EVERY feature, so the whole app can be
// tried (or shown in a demo) right after setup:
//
//   npm run seed:all            add whatever is missing (safe to run again and again)
//   npm run seed:all -- --reset also put the seeded events, vendors and deliveries back to their
//                               starting state, and give the demo food accounts a clean start
//                               (your own records are never touched)
//
// What it runs, in order:
//   1. an admin account                          (#20 review queue, #21 revoke)
//   2. seedEvent      events for a demo host     (Tareq: #9 – #14)
//   3. seedProvider   4 vendors, 1 still pending (Ridita: #16 – #21)
//   4. seedFood       donor + coordinators       (Fiona: #23 – #28) plus a ready food request,
//                     a second food post, and a coordinator waiting in the admin queue
//   5. seedAssignment03  collectors and deliveries (the Assignment 03 API)
//
// Every account logs in with the demo password: SEED_USER_PASSWORD, or "password123".
// The admin uses ADMIN_EMAIL / ADMIN_PASSWORD from .env when both are set; otherwise a demo
// admin (admin@example.com + the demo password) is made, except when NODE_ENV is "production".
require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const CoordinatorCredential = require("../models/CoordinatorCredential");
const Reservation = require("../models/Reservation");
const { hashPassword } = require("../utils/password");
const { seedEvent, DEMO_HOST } = require("./seedEvent");
const { seedProvider, buildSeedData: buildProviderData } = require("./seedProvider");
const { seedFoodAccounts, seedDemoFoodPost } = require("./seedFood");
const { seedAssignment03 } = require("./seedAssignment03");

const DEMO_PASSWORD = process.env.SEED_USER_PASSWORD || "password123";
const DEMO_ADMIN = { name: "Demo Admin", email: "admin@example.com" };
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

// ---------------------------------------------------------------------------
// 1. Admin
// ---------------------------------------------------------------------------

// Makes the admin only if that email has no account yet. An existing account is left alone, so
// running the seed never changes a real admin's password or logs anyone out.
async function seedAdmin() {
  const fromEnv = process.env.ADMIN_EMAIL && process.env.ADMIN_PASSWORD;
  if (!fromEnv && process.env.NODE_ENV === "production") {
    return { skipped: "NODE_ENV is production and ADMIN_EMAIL / ADMIN_PASSWORD are not set" };
  }
  const name = fromEnv ? (process.env.ADMIN_NAME || "Site Admin").trim() : DEMO_ADMIN.name;
  const email = (fromEnv ? process.env.ADMIN_EMAIL : DEMO_ADMIN.email).trim().toLowerCase();
  const password = fromEnv ? process.env.ADMIN_PASSWORD : DEMO_PASSWORD;

  const existing = await User.findOne({ email });
  if (existing) return { email, created: false, role: existing.role, fromEnv };
  await User.create({ name, email, passwordHash: await hashPassword(password), role: "admin", status: "active" });
  return { email, created: true, role: "admin", fromEnv };
}

// ---------------------------------------------------------------------------
// 4. Extra surplus-food data (on top of seedFood's accounts and biryani post)
// ---------------------------------------------------------------------------

// A second open post in a COUNTED unit (meal boxes). It is never suggested for a request in kg,
// because matching (#27) only compares posts whose units can be converted. Street Meals can
// request meal boxes to see it matched. Skipped if the donor already has this post open.
async function seedMealBoxPost(now) {
  const donor = await User.findOne({ email: "food.donor@example.com" });
  if (!donor) return null;
  const title = "Vegetable pulao meal boxes";
  const open = await FoodListing.findOne({
    donor: donor._id, title, status: { $in: FoodListing.ACTIVE_STATUSES }, pickupEnd: { $gt: now }
  });
  if (open) return { listing: open, created: false };
  const listing = await FoodListing.create({
    donor: donor._id,
    title,
    description: "Packed meal boxes from a corporate lunch.",
    quantity: 25,
    remainingQuantity: 25,
    unit: "meal_box",
    dietaryTags: ["vegetarian", "halal"],
    pickupLocation: { address: "Section 1, Mirpur 1, Dhaka", lat: 23.7956, lon: 90.3537 },
    pickupStart: now,
    pickupEnd: new Date(now.getTime() + 8 * HOUR)
  });
  return { listing, created: true };
}

// An open request for Hope Orphanage, 1.4 km from the biryani, so "Suggested food" (#27) and
// "Reserve" (#28) work straight away. Skipped if they already have an open request.
async function seedHopeRequest(now) {
  const hope = await User.findOne({ email: "hope.orphanage@example.com" });
  if (!hope) return null;
  const open = await FoodRequest.findOne({
    coordinator: hope._id, status: { $in: FoodRequest.OPEN_STATUSES }, deadline: { $gt: now }
  });
  if (open) return { request: open, created: false };
  const request = await FoodRequest.create({
    coordinator: hope._id,
    quantity: 20,
    unit: "kg",
    dietaryNeeds: ["halal"],
    location: { address: "Hope Orphanage, Road 3, Mirpur 10, Dhaka", lat: 23.8069, lon: 90.3687 },
    deadline: new Date(now.getTime() + 2 * DAY),
    peopleToServe: 60,
    notes: "Dinner for the children. We can pick up by van."
  });
  return { request, created: true };
}

// Puts the pending coordinator in the admin review queue (#20) with a proof document.
// The document is a placeholder (no real file in Cloudinary), so the admin can approve or reject
// it, but "open file" will not show a file.
async function seedWaitingProof() {
  const waiting = await User.findOne({ email: "waiting.coordinator@example.com" });
  if (!waiting) return null;
  const existing = await CoordinatorCredential.findOne({ user: waiting._id });
  if (existing) return { credential: existing, created: false };
  const credential = await CoordinatorCredential.create({
    user: waiting._id,
    proofType: "orphanage_registration",
    document: {
      fileName: "orphanage-registration.pdf",
      publicId: "demo-seed/waiting-coordinator-registration",
      resourceType: "raw",
      format: "pdf",
      mimeType: "application/pdf",
      bytes: 120000
    },
    status: "pending"
  });
  return { credential, created: true };
}

// With --reset: clears what practice runs left behind in the DEMO accounts' surplus food
// (reservations, requests, posts) and puts the waiting coordinator back in the admin queue, so
// the steps above make everything fresh again. Nobody else's food data is ever touched: if a
// demo account is linked to someone else's data (e.g. reserved a real post), nothing is deleted.
const DEMO_FOOD_EMAILS = [
  "food.donor@example.com", "hope.orphanage@example.com", "street.meals@example.com",
  "waiting.coordinator@example.com", DEMO_HOST.email
];

async function resetDemoFood() {
  const users = await User.find({ email: { $in: DEMO_FOOD_EMAILS } }).select("_id");
  const userIds = users.map((u) => String(u._id));
  const listingIds = (await FoodListing.find({ donor: { $in: userIds } }).select("_id")).map((l) => String(l._id));
  const reservations = await Reservation.find({ $or: [{ coordinator: { $in: userIds } }, { listing: { $in: listingIds } }] });

  const linkedToOthers = reservations.some((r) => !userIds.includes(String(r.coordinator)) || !listingIds.includes(String(r.listing)));
  if (linkedToOthers) {
    return { skipped: "a demo account has a reservation linked to a non-demo account, so demo food was left as it is" };
  }

  const [r, q, l] = await Promise.all([
    Reservation.deleteMany({ _id: { $in: reservations.map((x) => x._id) } }),
    FoodRequest.deleteMany({ coordinator: { $in: userIds } }),
    FoodListing.deleteMany({ _id: { $in: listingIds } })
  ]);
  await CoordinatorCredential.updateOne(
    { user: { $in: userIds }, status: { $ne: "pending" } },
    { $set: { status: "pending", reviewedAt: null, reviewedBy: null, reviewNote: "", rejectionReason: "" } }
  );
  return { reservations: r.deletedCount, requests: q.deletedCount, posts: l.deletedCount };
}

// ---------------------------------------------------------------------------
// Everything together
// ---------------------------------------------------------------------------

async function seedAll({ reset = false, now = new Date(), log = console.log } = {}) {
  const quiet = () => {}; // the other seeds' own summaries; this one prints a shorter one

  log("1. Admin");
  const admin = await seedAdmin();
  log(admin.skipped ? `   skipped: ${admin.skipped}` : `   ${admin.created ? "created" : "already exists"}  ${admin.email}`);

  log("2. Events (host)");
  const events = await seedEvent({ reset, now, log: quiet });
  log(`   ${events.events.inserted} events added, ${events.events.reset} reset, ${events.events.skipped} already there`);

  log("3. Vendors");
  const vendors = await seedProvider({ reset, now, log: quiet });
  log(`   ${vendors.providers.inserted} vendors added, ${vendors.providers.reset} reset, ${vendors.providers.skipped} already there`);

  log("4. Surplus food");
  if (reset) {
    const cleared = await resetDemoFood();
    log(cleared.skipped
      ? `   skipped clean-up: ${cleared.skipped}`
      : `   cleared practice data: ${cleared.posts} posts, ${cleared.requests} requests, ${cleared.reservations} reservations`);
  }
  await seedFoodAccounts(); // also puts each demo account's status back (e.g. the waiting coordinator to pending)
  const biryani = await seedDemoFoodPost(now);
  const mealBoxes = await seedMealBoxPost(now);
  const request = await seedHopeRequest(now);
  const proof = await seedWaitingProof();
  const said = (result, what) => result && log(`   ${result.created ? "added" : "kept"}  ${what}`);
  said(biryani, "food post: 30 kg halal chicken biryani (Mirpur 2)");
  said(mealBoxes, "food post: 25 vegetable pulao meal boxes (Mirpur 1)");
  said(request, "Hope Orphanage request: 20 kg halal (Mirpur 10)");
  said(proof, "Waiting Coordinator's proof in the admin queue");

  log("5. Deliveries (Assignment 03)");
  const deliveries = await seedAssignment03({ reset, now, log: quiet });
  const total = (field) => Object.values(deliveries).reduce((sum, c) => sum + (c[field] || 0), 0);
  log(`   ${total("inserted")} records added, ${total("reset")} reset, ${total("skipped")} already there`);

  return { admin, events, vendors, biryani, mealBoxes, request, proof, deliveries };
}

function printLogins(admin, log = console.log) {
  const vendors = buildProviderData().providers;
  const rows = [
    [admin.skipped ? "(no admin made)" : admin.email, "admin", "review queue, approve / reject / revoke (#20, #21)"],
    [DEMO_HOST.email, "host", "events, menu & budget, invitations, RSVPs, leftover food (#9 – #14, #24)"],
    ...vendors.map((p) => [p.email, "vendor", `${p.name}${p.credential.status === "approved" ? "" : " (PENDING: in the admin queue)"}`]),
    ["food.donor@example.com", "donor", "post food, duplicates (#24, #25)"],
    ["hope.orphanage@example.com", "coordinator", "has a request ready: matches and reserve (#26 – #28)"],
    ["street.meals@example.com", "coordinator", "second coordinator, to show 'only X left' (#28)"],
    ["waiting.coordinator@example.com", "coordinator", "PENDING: blocked from requesting, in the admin queue (#23, #20)"]
  ];
  const demoPassword = process.env.SEED_USER_PASSWORD ? "the one in SEED_USER_PASSWORD" : "password123";
  log(`\nLog in with these. Password: ${demoPassword}${admin.fromEnv ? " (the admin uses ADMIN_PASSWORD from .env)" : ""}.`);
  for (const [email, role, what] of rows) log(`  ${email.padEnd(34)} ${role.padEnd(12)} ${what}`);
}

async function main() {
  const reset = process.argv.includes("--reset");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to database '${mongoose.connection.name}'.`);
  console.log(reset
    ? "Mode: --reset (seeded events, vendors, deliveries and the demo food go back to their starting state)\n"
    : "Mode: add what is missing (nothing that exists is changed)\n");
  const { admin } = await seedAll({ reset });
  printLogins(admin);
  await mongoose.disconnect();
}

if (require.main === module) {
  // Same DNS workaround as app.js: some networks refuse the SRV lookup that mongodb+srv:// URIs need.
  require("node:dns").setServers(["8.8.8.8", "1.1.1.1"]);
  main().catch(async (error) => {
    console.error(`Seeding failed: ${error.message}`);
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}

module.exports = { seedAll, seedAdmin, seedMealBoxPost, seedHopeRequest, seedWaitingProof, resetDemoFood, DEMO_ADMIN };
