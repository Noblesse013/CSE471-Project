require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");
const { hashPassword } = require("../utils/password");

// Demo accounts are Event Hosts. They all share this password (set SEED_USER_PASSWORD to change it).
const DEMO_PASSWORD = process.env.SEED_USER_PASSWORD || "password123";

const users = [
  { name: "John Doe", email: "john.doe@example.com" },
  { name: "Jane Smith", email: "jane.smith@example.com" },
  { name: "Alice Johnson", email: "alice.johnson@example.com" },
  { name: "Bob Williams", email: "bob.williams@example.com" },
  { name: "Charlie Brown", email: "charlie.brown@example.com" },
  { name: "David Miller", email: "david.miller@example.com" },
  { name: "Emma Wilson", email: "emma.wilson@example.com" },
  { name: "Michael Davis", email: "michael.davis@example.com" },
  { name: "Sophia Taylor", email: "sophia.taylor@example.com" },
  { name: "James Anderson", email: "james.anderson@example.com" }
];

async function seed() {
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  const results = await Promise.all(
    users.map((user) =>
      User.updateOne(
        { email: user.email },
        { $set: user },
        { upsert: true }
      )
    )
  );

  // Give a password and role to demo users that do not have one yet (including ones seeded before login existed).
  // Users who already have a password keep it.
  await User.updateMany(
    { email: { $in: users.map((user) => user.email) }, passwordHash: { $exists: false } },
    { $set: { passwordHash: await hashPassword(DEMO_PASSWORD), role: "host", status: "active" } }
  );

  const inserted = results.filter(r => r.upsertedCount === 1).length;
  const updated = results.filter(r => r.modifiedCount === 1).length;
  const skipped = results.filter(r => r.matchedCount === 1 && r.modifiedCount === 0).length;

  console.log(`${inserted} new users inserted, ${updated} existing users updated, and ${skipped} unchanged users skipped.`);
  console.log(process.env.SEED_USER_PASSWORD
    ? "Demo users log in with the password set in SEED_USER_PASSWORD."
    : "Demo users log in with the default demo password (see docs/AUTH_API_GUIDE.md).");
  await mongoose.disconnect();
}

seed().catch(async (error) => {
  console.error(`Seeding failed: ${error.message}`);
  await mongoose.disconnect();
  process.exitCode = 1;
});
