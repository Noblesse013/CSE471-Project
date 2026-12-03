// Demo accounts for surplus food (#26, #27, #28), so food requests can be tried before the
// admin approval page (#20) exists. Run with:  npm run seed:food
//
// - Hope Orphanage and Street Meals Dhaka are APPROVED coordinators (status "active").
// - Waiting Coordinator is still PENDING, to see the "waiting for approval" message.
// - Dhaka Food Donor posts surplus food.
//
// They all log in with the demo password (SEED_USER_PASSWORD, or the default in docs/AUTH_API_GUIDE.md).
// Running it again is safe: existing accounts keep their password and only get the role and status back.
require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");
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

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  const results = await seedFoodAccounts();
  for (const r of results) {
    console.log(`${r.created ? "created" : "updated"}  ${r.email}  (${r.role}${r.coordinatorType ? `, ${r.coordinatorType}` : ""}, ${r.status})`);
  }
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

module.exports = { seedFoodAccounts, ACCOUNTS };
