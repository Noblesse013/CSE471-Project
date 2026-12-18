// Surplus food showcase data that stays usable for 2 days, without re-seeding anything else.
//
//   npm run seed:showcase              add what is missing (safe to run again)
//   npm run seed:showcase -- --reset   first clear the demo food accounts' surplus food, then add it fresh
//
// Only the surplus food demo accounts are touched (food.donor, hope.orphanage, street.meals,
// green.leaf, waiting.coordinator). Events, vendors, Assignment 03 records and everyone else's
// data are left alone. It adds:
//   - collectors for Hope Orphanage (Karim, who can log in) and Street Meals (Rafi)
//   - two food posts that stay open for 2 days, and a request from each coordinator that matches them
//   - six delivered pickups covering every Module 3 step (#99): one to confirm, one partly accepted
//     with unsafe and disputed food, one fully recorded with waste, one with a correction for the
//     admin, one to hand out on the street, and one with distributions and a destination change
// Bell messages are made the same way the app makes them. Telegram and email are switched off
// while it runs, so nothing is sent to anyone.
for (const key of ["TELEGRAM_BOT_TOKEN", "SMTP_HOST", "SMTP_USER", "SMTP_PASS"]) process.env[key] = "";
require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");
const Collector = require("../models/Collector");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const OutcomeRequest = require("../models/OutcomeRequest");
const Notification = require("../models/Notification");
const { hashPassword } = require("../utils/password");
const foodOutcome = require("../utils/foodOutcome");
const outcomeNotify = require("../utils/outcomeNotify");
const { dhakaDateOf } = require("../utils/availability");
const { seedFoodAccounts } = require("./seedFood");
const { seedAdmin, seedWaitingProof } = require("./seedAll");

const DEMO_PASSWORD = process.env.SEED_USER_PASSWORD || "password123";
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
// How long the open food and requests stay usable.
const SHOWCASE_HOURS = 48;

const EXTRA_ACCOUNTS = [
  { name: "Green Leaf Children's Home", email: "green.leaf@example.com", role: "coordinator", coordinatorType: "orphanage", status: "active" },
  { name: "Karim Ahmed", email: "karim.collector@example.com", role: "collector", coordinatorType: null, status: "active" }
];
const SHOWCASE_EMAILS = [
  "food.donor@example.com", "hope.orphanage@example.com", "street.meals@example.com",
  "waiting.coordinator@example.com", "green.leaf@example.com", "karim.collector@example.com"
];

const DONOR_PLACE = { address: "Road 7, Dhanmondi, Dhaka", lat: 23.7465, lon: 90.376 };
const HOPE_PLACE = { address: "Hope Orphanage, Road 3, Mirpur 10, Dhaka", lat: 23.8069, lon: 90.3687 };
const STREET_PLACE = { address: "Kamalapur Railway Station, Dhaka", lat: 23.7322, lon: 90.4256 };

async function seedAccounts() {
  await seedFoodAccounts();
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  for (const account of EXTRA_ACCOUNTS) {
    await User.updateOne({ email: account.email }, { $set: account, $setOnInsert: { passwordHash } }, { upsert: true, runValidators: true });
  }
  const users = await User.find({ email: { $in: SHOWCASE_EMAILS } });
  const by = (email) => users.find((user) => user.email === email);
  return {
    donor: by("food.donor@example.com"),
    hope: by("hope.orphanage@example.com"),
    street: by("street.meals@example.com"),
    greenLeaf: by("green.leaf@example.com"),
    karimUser: by("karim.collector@example.com")
  };
}

async function seedCollectors({ hope, street, karimUser }) {
  const upsert = (seedKey, fields) => Collector.findOneAndUpdate(
    { seedKey },
    { $set: { ...fields, isActive: true, availability: "available" }, $setOnInsert: { seedKey } },
    { upsert: true, new: true, runValidators: true }
  );
  const karim = await upsert("showcase-collector-karim", {
    name: "Karim Ahmed", phone: "+8801712345678", email: "karim.collector@example.com",
    serviceArea: "Mirpur", vehicleType: "motorbike", coordinator: hope._id, user: karimUser._id
  });
  const rafi = await upsert("showcase-collector-rafi", {
    name: "Rafi Hasan", phone: "+8801812345678", serviceArea: "Motijheel", vehicleType: "bicycle", coordinator: street._id
  });
  return { karim, rafi };
}

// An open post that lasts the whole showcase. An open post with the same title that already lasts
// long enough is kept; a shorter one is left as it is and a new one is added.
async function seedOpenPost(donor, fields, now) {
  const until = new Date(now.getTime() + SHOWCASE_HOURS * HOUR);
  const existing = await FoodListing.findOne({
    donor: donor._id, title: fields.title, hiddenAt: null,
    status: { $in: FoodListing.ACTIVE_STATUSES }, pickupEnd: { $gte: new Date(until.getTime() - HOUR) }
  });
  if (existing) return { listing: existing, created: false };
  const listing = await FoodListing.create({
    donor: donor._id, ...fields, remainingQuantity: fields.quantity, pickupStart: now, pickupEnd: until
  });
  return { listing, created: true };
}

// An open request that lasts past the showcase (a day longer than the food).
async function seedOpenRequest(coordinator, fields, now) {
  const until = new Date(now.getTime() + SHOWCASE_HOURS * HOUR + DAY);
  const existing = await FoodRequest.findOne({
    coordinator: coordinator._id, unit: fields.unit, status: "pending", deadline: { $gte: new Date(until.getTime() - DAY) }
  });
  if (existing) return { request: existing, created: false };
  const request = await FoodRequest.create({ coordinator: coordinator._id, ...fields, deadline: until });
  return { request, created: true };
}

// One pickup that was delivered `ago` ms before `now`, made the way the app makes it: a full food
// post, a matched request, a completed reservation, the pickup's activity, and the outcome record.
async function seedDelivered(seedKey, { donor, coordinator, collector, food, quantity, unit, ago, destination }, now) {
  const existing = await Pickup.findOne({ seedKey });
  if (existing) return { pickup: existing, delivery: await Delivery.findOne({ pickup: existing._id }), created: false };

  const deliveredAt = new Date(now.getTime() - ago);
  const start = new Date(deliveredAt.getTime() - 3 * HOUR);
  const step = (minutes) => new Date(start.getTime() + minutes * 60 * 1000);
  const listing = await FoodListing.create({
    donor: donor._id, title: food, quantity, remainingQuantity: 0, unit, status: "reserved",
    pickupLocation: DONOR_PLACE, pickupStart: start, pickupEnd: new Date(start.getTime() + 4 * HOUR)
  });
  const request = await FoodRequest.create({
    coordinator: coordinator._id, quantity, unit, reservedQuantity: quantity, status: "matched",
    location: { address: destination, lat: 23.78, lon: 90.38 }, deadline: new Date(start.getTime() + 6 * HOUR)
  });
  const reservation = await Reservation.create({
    listing: listing._id, request: request._id, coordinator: coordinator._id,
    quantity, unit, requestQuantity: quantity, status: "completed", pickupLocked: true
  });
  const by = collector.user || null;
  const pickup = await Pickup.create({
    seedKey, reservation: reservation._id, coordinator: coordinator._id, collector: collector._id,
    foodName: food, quantity, unit, pickupLocation: DONOR_PLACE.address, destination,
    scheduledPickupTime: step(30), pickupWindowStart: start, pickupWindowEnd: listing.pickupEnd,
    status: "delivered", active: false, deliveredAt,
    activity: [
      { type: "created", actor: coordinator._id, at: step(0) },
      { type: "assigned", actor: coordinator._id, collector: collector._id, at: step(10) },
      { type: "status_changed", fromStatus: "assigned", toStatus: "collected", actor: by, at: step(40) },
      { type: "status_changed", fromStatus: "collected", toStatus: "in_transit", actor: by, at: step(50) },
      { type: "status_changed", fromStatus: "in_transit", toStatus: "delivered", actor: by, at: deliveredAt }
    ]
  });
  const delivery = await foodOutcome.recordDeliveredOutcome(pickup);
  return { pickup, delivery, created: true };
}

async function confirm(delivery, coordinator, body) {
  const { error, arrival } = foodOutcome.readArrival(body, { delivered: delivery.deliveredQuantity, unit: delivery.unit });
  if (error) throw new Error(`Showcase confirmation is invalid: ${error}`);
  const saved = await foodOutcome.confirmArrival(delivery, arrival, coordinator);
  await outcomeNotify.notifyArrivalConfirmed(saved, coordinator);
  return saved;
}

// The six delivered pickups (A-F in PRACTICE_MODULE3.md). Each is made only once (by seedKey).
async function seedDeliveries(people, collectors, now) {
  const { donor, hope, street, greenLeaf } = people;
  const { karim, rafi } = collectors;
  const toHope = { donor, coordinator: hope, collector: karim, destination: HOPE_PLACE.address };
  const toStreet = { donor, coordinator: street, collector: rafi, destination: STREET_PLACE.address };
  const day = (ago) => dhakaDateOf(new Date(now.getTime() - ago));
  const made = [];

  // A. Waiting for Hope to confirm what arrived.
  const a = await seedDelivered("showcase-A", { ...toHope, food: "Chicken biryani", quantity: 20, unit: "kg", ago: HOUR }, now);
  made.push(["A", "Hope · Chicken biryani 20 kg · waiting for confirmation", a]);

  // B. Partly accepted, with unsafe and disputed plates, 3 plates still to record.
  const b = await seedDelivered("showcase-B", { ...toHope, food: "Vegetable khichuri", quantity: 40, unit: "plate", ago: DAY }, now);
  if (b.created) {
    await confirm(b.delivery, hope, {
      received: 38, accepted: 30, rejectedUnsafe: 3, safetyReason: "Smelled sour when the lids were opened",
      disputed: 2, disputeReason: "wrong_item", disputeDetails: "Two plates were plain dal, not khichuri", note: "Counted in the kitchen"
    });
  }
  made.push(["B", "Hope · Vegetable khichuri 40 plates · partly accepted", b]);

  // C. Everything recorded: 8 kg accepted and 2 kg thrown away.
  const c = await seedDelivered("showcase-C", { ...toHope, food: "Fruit salad", quantity: 10, unit: "kg", ago: 5 * DAY }, now);
  if (c.created) {
    const confirmed = await confirm(c.delivery, hope, { received: 10, accepted: 8 });
    const disposal = { quantity: 2, reason: "expired", note: "Past its best by the evening" };
    const saved = await foodOutcome.recordDisposal(confirmed, disposal, hope);
    await outcomeNotify.notifyDisposal(saved.delivery, disposal, hope);
  }
  made.push(["C", "Hope · Fruit salad 10 kg · all recorded", c]);

  // D. Confirmed with 2 kg disputed; the donor asked for a correction the admin can review.
  const d = await seedDelivered("showcase-D", { ...toHope, food: "Chicken curry", quantity: 12, unit: "kg", ago: 2 * DAY }, now);
  if (d.created) {
    const saved = await confirm(d.delivery, hope, {
      received: 12, accepted: 10, disputed: 2, disputeReason: "quantity_mismatch", disputeDetails: "Two trays looked half full"
    });
    await OutcomeRequest.create({
      delivery: saved._id, requestedBy: donor._id, type: "correction",
      reason: "Our kitchen weighed the trays: only 1 kg was really short.", parts: { accepted: 11, disputed: 1 }
    });
  }
  made.push(["D", "Hope · Chicken curry 12 kg · correction waiting for the admin", d]);

  // E. Street Meals hasn't handed anything out yet.
  const e = await seedDelivered("showcase-E", { ...toStreet, food: "Bread and banana packs", quantity: 60, unit: "packet", ago: 2 * HOUR }, now);
  made.push(["E", "Street Meals · Bread and banana packs 60 · nothing handed out yet", e]);

  // F. Two street distributions, 4 kg left, and a destination change waiting for the admin.
  const f = await seedDelivered("showcase-F", { ...toStreet, food: "Egg fried rice", quantity: 15, unit: "kg", ago: 3 * DAY }, now);
  if (f.created) {
    let current = f.delivery;
    for (const entry of [
      { quantity: 6, peopleServed: 30, area: "Kamalapur station", distributedOn: day(3 * DAY) },
      { quantity: 5, peopleServed: 25, area: "Sadarghat launch terminal", distributedOn: day(2 * DAY) }
    ]) {
      const saved = await foodOutcome.recordDistribution(current, entry, street);
      await outcomeNotify.notifyDistribution(saved.delivery, entry, street);
      current = saved.delivery;
    }
    await OutcomeRequest.create({
      delivery: current._id, requestedBy: street._id, type: "destination_change",
      reason: "We can't keep it cold overnight; Green Leaf can use it for dinner.", destinationCoordinator: greenLeaf._id, quantity: 2
    });
  }
  made.push(["F", "Street Meals · Egg fried rice 15 kg · handed out, destination change waiting", f]);
  return made;
}

// With --reset: removes the surplus food of the showcase accounts (posts, requests, reservations,
// pickups, outcome records, outcome requests and their bell messages), so the seed starts fresh.
// If any of it is linked to someone outside these accounts, nothing is removed.
async function resetShowcase() {
  const users = await User.find({ email: { $in: SHOWCASE_EMAILS } }).select("_id");
  const ids = users.map((user) => String(user._id));
  const listings = await FoodListing.find({ donor: { $in: ids } }).select("_id");
  const listingIds = listings.map((listing) => String(listing._id));
  const reservations = await Reservation.find({ $or: [{ coordinator: { $in: ids } }, { listing: { $in: listingIds } }] });
  const linkedToOthers = reservations.some((r) => !ids.includes(String(r.coordinator)) || !listingIds.includes(String(r.listing)));
  if (linkedToOthers) {
    return { skipped: "a showcase account shares food with an account outside the showcase, so nothing was removed" };
  }
  const reservationIds = reservations.map((r) => r._id);
  const pickups = await Pickup.find({ reservation: { $in: reservationIds } }).select("_id");
  const deliveries = await Delivery.find({ pickup: { $in: pickups.map((p) => p._id) } }).select("_id");
  const [r, q, l, p, dl, o, n] = await Promise.all([
    Reservation.deleteMany({ _id: { $in: reservationIds } }),
    FoodRequest.deleteMany({ coordinator: { $in: ids } }),
    FoodListing.deleteMany({ _id: { $in: listingIds } }),
    Pickup.deleteMany({ _id: { $in: pickups.map((x) => x._id) } }),
    Delivery.deleteMany({ _id: { $in: deliveries.map((x) => x._id) } }),
    OutcomeRequest.deleteMany({ delivery: { $in: deliveries.map((x) => x._id) } }),
    Notification.deleteMany({ user: { $in: ids } })
  ]);
  return {
    posts: l.deletedCount, requests: q.deletedCount, reservations: r.deletedCount, pickups: p.deletedCount,
    deliveries: dl.deletedCount, outcomeRequests: o.deletedCount, notifications: n.deletedCount
  };
}

async function seedShowcase({ reset = false, now = new Date(), log = console.log } = {}) {
  if (reset) {
    const cleared = await resetShowcase();
    log(cleared.skipped
      ? `Skipped clean-up: ${cleared.skipped}`
      : `Cleared: ${cleared.posts} posts, ${cleared.requests} requests, ${cleared.reservations} reservations, ${cleared.pickups} pickups, `
        + `${cleared.deliveries} outcome records, ${cleared.outcomeRequests} outcome requests, ${cleared.notifications} bell messages`);
  }

  const admin = await seedAdmin();
  const people = await seedAccounts();
  await seedWaitingProof();
  const collectors = await seedCollectors(people);

  const biryani = await seedOpenPost(people.donor, {
    title: "Chicken biryani", description: "Left over from a wedding lunch, packed in foil trays.",
    quantity: 30, unit: "kg", dietaryTags: ["halal"],
    pickupLocation: { address: "Community Centre, Road 7, Mirpur 2, Dhaka", lat: 23.8103, lon: 90.355 }
  }, now);
  const boxes = await seedOpenPost(people.donor, {
    title: "Vegetable pulao meal boxes", description: "Packed meal boxes from a corporate lunch.",
    quantity: 25, unit: "meal_box", dietaryTags: ["vegetarian", "halal"],
    pickupLocation: { address: "Section 1, Mirpur 1, Dhaka", lat: 23.7956, lon: 90.3537 }
  }, now);
  const hopeRequest = await seedOpenRequest(people.hope, {
    quantity: 20, unit: "kg", dietaryNeeds: ["halal"], location: HOPE_PLACE, peopleToServe: 60,
    notes: "Dinner for the children. We can pick up by van."
  }, now);
  const streetRequest = await seedOpenRequest(people.street, {
    quantity: 10, unit: "meal_box", location: STREET_PLACE, peopleToServe: 10,
    notes: "Evening round at the station."
  }, now);

  const deliveries = await seedDeliveries(people, collectors, now);

  const said = (result, what) => log(`${result.created ? "added" : "kept "}  ${what}`);
  log(`Admin: ${admin.skipped ? `skipped (${admin.skipped})` : admin.email}`);
  log(`Collectors: Karim Ahmed (Hope Orphanage, logs in as karim.collector@example.com), Rafi Hasan (Street Meals)`);
  said(biryani, `food post: 30 kg halal chicken biryani, open until ${biryani.listing.pickupEnd.toISOString()}`);
  said(boxes, `food post: 25 vegetable pulao meal boxes, open until ${boxes.listing.pickupEnd.toISOString()}`);
  said(hopeRequest, "Hope Orphanage request: 20 kg halal (matches the biryani)");
  said(streetRequest, "Street Meals request: 10 meal boxes (matches the pulao)");
  for (const [key, what, result] of deliveries) said(result, `delivered ${key}: ${what}`);
  return { admin, people, collectors, biryani, boxes, hopeRequest, streetRequest, deliveries };
}

async function main() {
  const reset = process.argv.includes("--reset");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to database '${mongoose.connection.name}'.`);
  console.log(reset ? "Mode: --reset (the showcase accounts' surplus food is cleared and added fresh)\n" : "Mode: add what is missing\n");
  await seedShowcase({ reset });
  const password = process.env.SEED_USER_PASSWORD ? "the one in SEED_USER_PASSWORD" : "password123";
  console.log(`\nOpen food and requests stay usable for ${SHOWCASE_HOURS} hours. Password for every account: ${password}.`);
  console.log("  food.donor@example.com · hope.orphanage@example.com · street.meals@example.com · green.leaf@example.com");
  console.log("  karim.collector@example.com · admin@example.com");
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

module.exports = { SHOWCASE_HOURS, SHOWCASE_EMAILS, seedShowcase, resetShowcase };
