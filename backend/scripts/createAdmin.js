// Creates an admin account. Admins cannot sign up through the public register form.
//
//   ADMIN_NAME="Site Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='a-long-password' npm run create-admin
//
// If the email already belongs to an account, that account is promoted to an active admin,
// its password is replaced, and every browser logged in to it is logged out.
// Raising sessionVersion in the same write as the new password is what logs them out: old sessions
// stop working even if deleting them below fails, or a login was halfway through during the reset.
require("dotenv").config();

const mongoose = require("mongoose");
const User = require("../models/User");
const Session = require("../models/Session");
const { hashPassword, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = require("../utils/password");

async function createAdmin({ name, email, password }) {
  name = (name || "").trim();
  email = (email || "").trim().toLowerCase();
  if (name.length < 2) throw new Error("ADMIN_NAME must be at least 2 characters.");
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("ADMIN_EMAIL must be a valid email address.");
  if (!password || password.length < MIN_PASSWORD_LENGTH || password.length > MAX_PASSWORD_LENGTH) {
    throw new Error(`ADMIN_PASSWORD must be ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`);
  }

  const passwordHash = await hashPassword(password);
  const result = await User.updateOne(
    { email },
    { $set: { name, email, passwordHash, role: "admin", coordinatorType: null, status: "active", isActive: true }, $inc: { sessionVersion: 1 } },
    { upsert: true, runValidators: true }
  );
  // Cleanup only. The old sessions already stopped working when sessionVersion went up.
  const user = await User.findOne({ email }).select("_id");
  await Session.deleteMany({ user: user._id });
  return result.upsertedCount === 1 ? "created" : "updated";
}

async function main() {
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  const { ADMIN_NAME, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  const outcome = await createAdmin({ name: ADMIN_NAME, email: ADMIN_EMAIL, password: ADMIN_PASSWORD });
  console.log(`Admin account ${outcome}: ${ADMIN_EMAIL.trim().toLowerCase()}`);
}

if (require.main === module) {
  main()
    .catch((error) => {
      console.error(`Could not create admin: ${error.message}`);
      process.exitCode = 1;
    })
    .finally(() => mongoose.disconnect());
}

module.exports = { createAdmin };
