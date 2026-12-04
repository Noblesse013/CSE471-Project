// Demo accounts for surplus food (#26, #27, #28), so food requests can be tried before the
// admin approval page (#20) exists. Run with:  npm run seed:food
//
// - Hope Orphanage and Street Meals Dhaka are APPROVED coordinators (status "active").
// - Waiting Coordinator is still PENDING, to see the "waiting for approval" message.
// - Dhaka Food Donor posts surplus food. If they have no open post, a fresh one is added
//   (30 kg halal chicken biryani in Mirpur, pickup in the next few hours), so matching (#27)
//   has something to suggest to Hope Orphanage.
//
// They all log in with the demo password (SEED_USER_PASSWORD, or the default in docs/AUTH_API_GUIDE.md).
// Running it again is safe: existing accounts keep their password and only get the role and status back.
require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");
const FoodListing = require("../models/FoodListing");
const { hashPassword } = require("../utils/password");

const DEMO_PASSWORD = process.env.SEED_USER_PASSWORD || "password123";

const ACCOUNTS = [
  { name: "Hope Orphanage", email: "hope.orphanage@example.com", role: "coordinator", coordinatorType: "orphanage", status: "active" },
  { name: "Street Meals Dhaka", email: "street.meals@example.com", role: "coordinator", coordinatorType: "outreach", status: "active" },
  { name: "Waiting Coordinator", email: "waiting.coordinator@example.com", role: "coordinator", coordinatorType: "orphanage", status: "pending" },
  { name: "Dhaka Food Donor", email: "food.donor@example.com", role: "donor", coordinatorType: null, status: "active" }
];

async function seedFoodAccounts() {
  const passwordHash = await hashPassword(DEMO_PASSWORD);
  const results = [];
  for (const account of ACCOUNTS) {
    const result = await User.updateOne(
      { email: account.email },
      { $set: account, $setOnInsert: { passwordHash } },
      { upsert: true, runValidators: true }
    );
    results.push({ ...account, created: result.upsertedCount === 1 });
  }
  return results;
}

const HOUR = 60 * 60 * 1000;

// A food post near Hope Orphanage that is open right now. Skipped if the donor already has one.
async function seedDemoFoodPost(now = new Date()) {
  const donor = await User.findOne({ email: "food.donor@example.com" });
  if (!donor) return null;
  const open = await FoodListing.findOne({
    donor: donor._id, status: { $in: FoodListing.ACTIVE_STATUSES }, pickupEnd: { $gt: now }
  });
  if (open) return { listing: open, created: false };
  const listing = await FoodListing.create({
    donor: donor._id,
    title: "Chicken biryani",
    description: "Left over from a wedding lunch, packed in foil trays.",
    quantity: 30,
    remainingQuantity: 30,
    unit: "kg",
    dietaryTags: ["halal"],
    pickupLocation: { address: "Community Centre, Road 7, Mirpur 2, Dhaka", lat: 23.8103, lon: 90.355 },
    pickupStart: now,
    pickupEnd: new Date(now.getTime() + 6 * HOUR)
  });
  return { listing, created: true };
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  const results = await seedFoodAccounts();
  for (const r of results) {
    console.log(`${r.created ? "created" : "updated"}  ${r.email}  (${r.role}${r.coordinatorType ? `, ${r.coordinatorType}` : ""}, ${r.status})`);
  }
  const post = await seedDemoFoodPost();
  if (post) console.log(`${post.created ? "created" : "kept"}  food post "${post.listing.title}" (${post.listing.quantity} ${post.listing.unit}, open until ${post.listing.pickupEnd.toISOString()})`);
  console.log(process.env.SEED_USER_PASSWORD
    ? "New accounts log in with the password set in SEED_USER_PASSWORD."
    : "New accounts log in with the default demo password (see docs/AUTH_API_GUIDE.md).");
  await mongoose.disconnect();
}

if (require.main === module) {
  main().catch(async (error) => {
    console.error(`Seeding failed: ${error.message}`);
    await mongoose.disconnect();
    process.exitCode = 1;
  });
}

module.exports = { seedFoodAccounts, seedDemoFoodPost, ACCOUNTS };
