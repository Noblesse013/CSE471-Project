// Gives existing records their readable ids (utils/slugs.js), once, after this change is deployed:
//   vendor profiles  Provider.slug       -> /vendors/<slug>
//   bookings         Booking.reference   -> BK-<year>-<6 letters>
// New records get theirs when they are saved; this only fills in the ones made before.
// Safe to run again: it touches only records that have none, and never changes an _id.
//
//   node scripts/assignReadableIds.js            (uses MONGODB_URI from .env)
//   node scripts/assignReadableIds.js --dry-run  (only counts)
require("dotenv").config();
const mongoose = require("mongoose");
const Provider = require("../models/Provider");
const Booking = require("../models/Booking");

async function assignReadableIds({ dryRun = false, log = console.log } = {}) {
  await Promise.all([Provider.init(), Booking.init()]); // the unique indexes come first
  if (dryRun) {
    const none = { $in: [null, ""] };
    const [providers, bookings] = await Promise.all([
      Provider.countDocuments({ $or: [{ slug: { $exists: false } }, { slug: none }] }),
      Booking.countDocuments({ $or: [{ reference: { $exists: false } }, { reference: null }] })
    ]);
    log(`Would set ${providers} vendor addresses and ${bookings} booking references.`);
    return { providers, bookings };
  }
  const providers = await Provider.assignMissingSlugs();
  const bookings = await Booking.assignMissingReferences();
  log(`Set ${providers} vendor addresses and ${bookings} booking references.`);
  return { providers, bookings };
}

if (require.main === module) {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error("MONGODB_URI is not set.");
    process.exit(1);
  }
  mongoose
    .connect(uri)
    .then(() => assignReadableIds({ dryRun: process.argv.includes("--dry-run") }))
    .then(() => mongoose.disconnect())
    .catch(async (error) => {
      console.error(error.message);
      await mongoose.disconnect();
      process.exit(1);
    });
}

module.exports = { assignReadableIds };
