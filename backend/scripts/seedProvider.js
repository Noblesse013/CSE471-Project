require("dotenv").config();

const mongoose = require("mongoose");
const Provider = require("../models/Provider");
const User = require("../models/User");
const { hashPassword } = require("../utils/password");
const { addDays, todayInDhaka } = require("../utils/availability");

// Every seeded vendor logs in with this password (same variable as `npm run seed`).
const SEED_PASSWORD = process.env.SEED_USER_PASSWORD || "password123";

const { ObjectId } = mongoose.Types;
// 24-hex ids built from this feature's own prefix (a03c, a03f, a03d belong to teammates).
const oid = (n) => new ObjectId(`a03b${String(n).padStart(20, "0")}`);

// Stable ids: rerunning never duplicates, and Postman can use them directly.
const IDS = {
  providers: { GRAND_HALL: oid(1), SPICE_GARDEN: oid(2), SHAHI_DAWAT: oid(3), ELYSIAN: oid(4) },
  // The vendor account that owns each provider (#16). Same keys as `providers`.
  users: { GRAND_HALL: oid(11), SPICE_GARDEN: oid(12), SHAHI_DAWAT: oid(13), ELYSIAN: oid(14) },
  packages: {
    GH_SILVER: oid(101),
    GH_GOLD: oid(102),
    SG_FAMILY: oid(201),
    SG_CORPORATE: oid(202),
    SD_KACCHI: oid(301),
    SD_MUGHLAI: oid(302),
    EL_FULL: oid(401)
  },
  notifications: {
    GH_WELCOME: oid(1101),
    GH_APPROVED: oid(1102),
    SG_APPROVED: oid(1201),
    SD_APPROVED: oid(1301),
    EL_SUBMITTED: oid(1401)
  },
  documents: { GH_LICENSE: oid(2101), SG_LICENSE: oid(2201), SD_FOOD: oid(2301), EL_LICENSE: oid(2401), EL_NID: oid(2402) }
};

// "YYYY-MM-DD", `days` from now in local time.
// A day counted from today in Dhaka time, like every availability date (utils/availability.js, #18).
function dateFromNow(now, days) {
  return addDays(todayInDhaka(now), days);
}

function buildSeedData(now = new Date(), passwordHash = "") {
  const at = (days) => new Date(now.getTime() + days * 86400000);
  const P = IDS.packages;
  const N = IDS.notifications;
  const D = IDS.documents;
  const shifts = (overrides = {}) =>
    Provider.DEFAULT_SHIFTS.map((s) => ({ ...s, ...(overrides[s.name] || {}) }));
  const pkg = (_id, fields) => ({ _id, description: "", inclusions: [], isActive: true, maxGuests: null, createdAt: at(-60), updatedAt: at(-60), ...fields });
  const approved = (documents) => ({
    status: "approved",
    documents,
    submittedAt: at(-50),
    reviewedAt: at(-48),
    reviewedBy: "admin",
    reviewNote: "",
    rejectionReason: ""
  });

  const providers = [
    {
      _id: IDS.providers.GRAND_HALL,
      seedKey: "a03-provider-grand-hall",
      name: "Grand Hall",
      category: "venue",
      email: "bookings@grandhall.example.com",
      phone: "+8801711000001",
      description: "Air-conditioned banquet hall for weddings, receptions and corporate events.",
      location: { address: "Road 90, Gulshan 2, Dhaka", area: "Gulshan", city: "Dhaka", lat: 23.7925, lon: 90.4078 },
      capacity: { minGuests: 100, maxGuests: 800 },
      outsideCatering: { allowed: true, fee: 15000 },
      packages: [
        pkg(P.GH_SILVER, {
          name: "Silver Hall Package",
          description: "Hall rental with basic stage and lighting.",
          pricingType: "flat",
          price: 150000,
          minGuests: 100,
          maxGuests: 400,
          inclusions: ["Hall rental (6 hours)", "Basic stage", "Lighting"]
        }),
        pkg(P.GH_GOLD, {
          name: "Gold Wedding Package",
          description: "Full wedding setup with decoration and in-house dinner.",
          pricingType: "per_guest",
          price: 1200,
          minGuests: 200,
          maxGuests: 800,
          inclusions: ["Hall rental", "Stage decoration", "Dinner buffet", "Sound system"]
        })
      ],
      blackoutDates: [{ date: dateFromNow(now, 10), reason: "Annual maintenance" }],
      shifts: shifts(),
      notifications: [
        { _id: N.GH_WELCOME, type: "system", title: "Welcome to UTSHOB", message: "Add your packages and upload your documents to get verified.", read: true, createdAt: at(-60) },
        { _id: N.GH_APPROVED, type: "credential", title: "You are verified", message: "Your documents were approved.", read: false, createdAt: at(-48) }
      ],
      credential: approved([{ _id: D.GH_LICENSE, type: "venue_permit", url: "https://files.example.com/grand-hall/venue-permit.pdf", fileName: "venue-permit.pdf", uploadedAt: at(-50) }]),
      isActive: true
    },
    {
      _id: IDS.providers.SPICE_GARDEN,
      seedKey: "a03-provider-spice-garden",
      name: "Spice Garden",
      category: "restaurant",
      email: "events@spicegarden.example.com",
      phone: "+8801711000002",
      description: "Family restaurant with a private dining floor for small events.",
      location: { address: "Road 11, Banani, Dhaka", area: "Banani", city: "Dhaka", lat: 23.7937, lon: 90.4066 },
      capacity: { minGuests: 20, maxGuests: 150 },
      outsideCatering: { allowed: false, fee: 0 },
      packages: [
        pkg(P.SG_FAMILY, {
          name: "Family Dinner Set",
          pricingType: "per_guest",
          price: 850,
          minGuests: 20,
          maxGuests: 80,
          inclusions: ["Set menu", "Soft drinks", "Private floor"]
        }),
        pkg(P.SG_CORPORATE, {
          name: "Corporate Lunch",
          pricingType: "per_guest",
          price: 650,
          minGuests: 30,
          maxGuests: 150,
          inclusions: ["Buffet lunch", "Projector"]
        })
      ],
      blackoutDates: [],
      shifts: shifts({ morning: { isAvailable: false } }),
      notifications: [
        { _id: N.SG_APPROVED, type: "credential", title: "You are verified", message: "Your documents were approved.", read: false, createdAt: at(-48) }
      ],
      credential: approved([{ _id: D.SG_LICENSE, type: "trade_license", url: "https://files.example.com/spice-garden/trade-license.pdf", fileName: "trade-license.pdf", uploadedAt: at(-50) }]),
      isActive: true
    },
    {
      _id: IDS.providers.SHAHI_DAWAT,
      seedKey: "a03-provider-shahi-dawat",
      name: "Shahi Dawat",
      category: "caterer",
      email: "orders@shahidawat.example.com",
      phone: "+8801711000003",
      description: "Traditional Mughlai and kacchi biryani catering for any venue.",
      location: { address: "Lalbagh Road, Old Dhaka", area: "Lalbagh", city: "Dhaka", lat: 23.7194, lon: 90.3883 },
      capacity: { minGuests: 50, maxGuests: 1500 },
      outsideCatering: { allowed: false, fee: 0 },
      packages: [
        pkg(P.SD_KACCHI, {
          name: "Kacchi Biryani Feast",
          pricingType: "per_guest",
          price: 550,
          minGuests: 50,
          maxGuests: 1500,
          inclusions: ["Kacchi biryani", "Borhani", "Firni"]
        }),
        pkg(P.SD_MUGHLAI, {
          name: "Royal Mughlai Buffet",
          pricingType: "per_guest",
          price: 950,
          minGuests: 100,
          maxGuests: 1500,
          inclusions: ["Kacchi biryani", "Roast", "Rezala", "Kebab", "Dessert", "Service staff"]
        })
      ],
      blackoutDates: [{ date: dateFromNow(now, 14), reason: "Booked for a large private event" }],
      shifts: shifts(),
      notifications: [
        { _id: N.SD_APPROVED, type: "credential", title: "You are verified", message: "Your documents were approved.", read: true, createdAt: at(-48) }
      ],
      credential: approved([{ _id: D.SD_FOOD, type: "food_safety_license", url: "https://files.example.com/shahi-dawat/food-safety.pdf", fileName: "food-safety.pdf", uploadedAt: at(-50) }]),
      isActive: true
    },
    {
      _id: IDS.providers.ELYSIAN,
      seedKey: "a03-provider-elysian",
      name: "Elysian",
      category: "event_planner",
      email: "hello@elysian.example.com",
      phone: "+8801711000004",
      description: "Full-service wedding and event planning.",
      location: { address: "Road 27, Dhanmondi, Dhaka", area: "Dhanmondi", city: "Dhaka", lat: 23.7461, lon: 90.3742 },
      capacity: { minGuests: 50, maxGuests: 1000 },
      outsideCatering: { allowed: false, fee: 0 },
      packages: [
        pkg(P.EL_FULL, {
          name: "Full Wedding Planning",
          description: "Planning, vendor coordination and day-of management.",
          pricingType: "flat",
          price: 250000,
          minGuests: 50,
          maxGuests: 1000,
          inclusions: ["Planning sessions", "Vendor coordination", "Day-of coordinator"]
        })
      ],
      blackoutDates: [],
      shifts: shifts(),
      notifications: [
        { _id: N.EL_SUBMITTED, type: "credential", title: "Documents submitted", message: "Your documents are waiting for admin review.", read: false, createdAt: at(-2) }
      ],
      credential: {
        status: "pending",
        documents: [
          { _id: D.EL_LICENSE, type: "trade_license", url: "https://files.example.com/elysian/trade-license.pdf", fileName: "trade-license.pdf", uploadedAt: at(-2) },
          { _id: D.EL_NID, type: "national_id", url: "https://files.example.com/elysian/owner-nid.pdf", fileName: "owner-nid.pdf", uploadedAt: at(-2) }
        ],
        submittedAt: at(-2),
        reviewedAt: null,
        reviewedBy: null,
        reviewNote: "",
        rejectionReason: ""
      },
      isActive: true
    }
  ].map((p) => ({ ...p, createdAt: at(-60), updatedAt: at(-2) }));

  // One vendor account per provider, linked by Provider.owner. It logs in with the provider's
  // email. User.status follows credential.status (approved -> active, otherwise pending).
  const keyOf = Object.fromEntries(Object.entries(IDS.providers).map(([key, id]) => [String(id), key]));
  const users = providers.map((p) => {
    const key = keyOf[String(p._id)];
    p.owner = IDS.users[key];
    return {
      _id: IDS.users[key],
      name: `${p.name} Owner`,
      email: p.email,
      passwordHash,
      role: "vendor",
      coordinatorType: null,
      sessionVersion: 0,
      status: p.credential.status === "approved" ? "active" : "pending",
      createdAt: at(-60),
      updatedAt: at(-48)
    };
  });

  return { users, providers };
}

// ownedBy: the field that proves a record is this seed's (Users have no seedKey, so their email is used).
async function writeAll(Model, docs, reset, ownedBy = "seedKey") {
  const counts = { inserted: 0, reset: 0, skipped: 0, blocked: 0 };
  for (const doc of docs) {
    try {
      if (reset) {
        // Matches on _id AND seedKey (or email), so a record this seed does not own is never overwritten.
        const r = await Model.replaceOne({ _id: doc._id, [ownedBy]: doc[ownedBy] }, doc, { upsert: true, timestamps: false });
        if (r.upsertedCount) counts.inserted += 1;
        else counts.reset += 1;
      } else {
        const { _id, ...fields } = doc;
        const r = await Model.updateOne({ _id }, { $setOnInsert: fields }, { upsert: true, timestamps: false });
        if (r.upsertedCount) counts.inserted += 1;
        else counts.skipped += 1;
      }
    } catch (error) {
      if (error.code !== 11000) throw error;
      counts.blocked += 1;
      console.warn(`  ! ${Model.modelName} ${doc._id} not written: a record with the same unique key (e.g. email) exists that this seed does not own.`);
    }
  }
  return counts;
}

async function seedProvider({ reset = false, now = new Date(), log = console.log } = {}) {
  await Promise.all([Provider.init(), User.init()]);
  const data = buildSeedData(now, await hashPassword(SEED_PASSWORD));
  const summary = {
    users: await writeAll(User, data.users, reset, "email"),
    providers: await writeAll(Provider, data.providers, reset)
  };
  for (const [name, c] of Object.entries(summary)) {
    log(`  ${name}: ${c.inserted} inserted, ${c.reset} reset, ${c.skipped} already present (left unchanged), ${c.blocked} blocked`);
  }
  // The writes above go around save(), so the profile addresses (/vendors/<slug>) are set here.
  log(`  profile addresses: ${await Provider.assignMissingSlugs()} set`);
  return summary;
}

function printIdGuide(log = console.log) {
  const rows = [
    ["grandHallId", IDS.providers.GRAND_HALL, "venue, approved, allows outside catering (fee 15000)"],
    ["spiceGardenId", IDS.providers.SPICE_GARDEN, "restaurant, approved, no outside catering, morning closed"],
    ["shahiDawatId", IDS.providers.SHAHI_DAWAT, "caterer, approved"],
    ["elysianId", IDS.providers.ELYSIAN, "event planner, credential PENDING - approve/reject here"],
    ["grandHallSilverPackageId", IDS.packages.GH_SILVER, "Grand Hall flat package"],
    ["grandHallGoldPackageId", IDS.packages.GH_GOLD, "Grand Hall per-guest package"],
    ["grandHallUnreadNotificationId", IDS.notifications.GH_APPROVED, "unread notification"]
  ];
  log("\nUseful ids for Postman:");
  for (const [name, id, purpose] of rows) log(`  ${name.padEnd(30)} ${id}  ${purpose}`);
  log("\nVendor logins (POST /api/auth/login). Each owns the provider with the same email:");
  for (const p of buildSeedData().providers) log(`  ${p.email.padEnd(34)} ${p.name}`);
  log(process.env.SEED_USER_PASSWORD
    ? "  Password: the one set in SEED_USER_PASSWORD."
    : "  Password: the default demo password (see docs/AUTH_API_GUIDE.md).");
}

async function main() {
  const reset = process.argv.includes("--reset");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to database '${mongoose.connection.name}'.`);
  console.log(reset
    ? "Mode: --reset (restores ONLY the 4 seeded providers and their vendor accounts to their starting state)"
    : "Mode: insert missing records only (existing records are left unchanged)");
  await seedProvider({ reset });
  printIdGuide();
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

module.exports = { IDS, buildSeedData, seedProvider, SEED_PASSWORD };
