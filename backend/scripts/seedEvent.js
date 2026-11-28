require("dotenv").config();

const mongoose = require("mongoose");
const Event = require("../models/Event");
const Expense = require("../models/Expense");
const Contribution = require("../models/Contribution");
const User = require("../models/User");
const { hashPassword } = require("../utils/password");
const { quantityFor } = require("../controllers/eventController");

const { ObjectId } = mongoose.Types;
// 24-hex ids built from this feature's own prefix (a03b, a03c, a03d, a03e and a03f belong to teammates).
const oid = (n) => new ObjectId(`a03a${String(n).padStart(20, "0")}`);
const ids = (keys, start) => Object.fromEntries(keys.map((k, i) => [k, oid(start + i)]));

// Stable ids: rerunning never duplicates, and Postman variables can use them directly.
const IDS = {
  events: ids(["E01", "E02", "E03", "E04", "E05"], 1),
  expenses: ids(["X01", "X02", "X03", "X04", "X05", "X06", "X07"], 201),
  contributions: ids(["C01", "C02", "C03", "C04", "C05", "C06"], 301)
};

// The seeded events belong to this Event Host. Log in as them to try the event API.
// Password: SEED_USER_PASSWORD, or "password123" if it isn't set.
const DEMO_HOST = { name: "Demo Event Host", email: "event.host@example.com", role: "host" };

// Finds the demo host, or creates it. An existing account keeps its password.
async function ensureDemoHost() {
  const existing = await User.findOne({ email: DEMO_HOST.email });
  if (existing) return existing;
  const passwordHash = await hashPassword(process.env.SEED_USER_PASSWORD || "password123");
  try {
    return await User.create({ ...DEMO_HOST, passwordHash });
  } catch (error) {
    if (error.code === 11000) return User.findOne({ email: DEMO_HOST.email });
    throw error;
  }
}

function buildSeedData(now = new Date(), owner = null) {
  const day = 24 * 60 * 60 * 1000;
  const at = (days) => new Date(now.getTime() + days * day);
  // A day `days` from now at a fixed Dhaka clock time (UTC+6), e.g. onDay(30, 19) = 7:00 PM in 30 days.
  const onDay = (days, hour, minute = 0) => {
    const date = at(days);
    date.setUTCHours(hour - 6, minute, 0, 0);
    return date;
  };
  const E = IDS.events;
  const X = IDS.expenses;
  const C = IDS.contributions;

  const menu = (startId, headcount, items) => items.map(([name, category, portionPerGuest, unit, dietaryTags], i) => {
    const item = { _id: oid(startId + i), name, category, portionPerGuest, unit, dietaryTags };
    return { ...item, plannedQuantity: quantityFor(item, headcount) };
  });
  const rsvps = (startId, list) => list.map(([guestName, contact, response, partySize, dietaryNeeds, daysAgo], i) => ({
    _id: oid(startId + i), guestName, contact, response, partySize, dietaryNeeds, respondedAt: at(-daysAgo), updatedAt: at(-daysAgo)
  }));
  const history = (...entries) => entries.map(([type, daysAgo, note, changes = []]) => ({ type, at: at(-daysAgo), note, changes }));
  const statusChange = (from, to) => [{ field: "status", from, to }];

  const event = (key, fields) => ({
    _id: E[key],
    seedKey: `a03-event-${key.toLowerCase()}`,
    owner,
    currency: "BDT",
    dietaryRequirements: [],
    cancellationReason: null,
    invitation: null,
    rsvps: [],
    ...fields,
    foodPlan: { headcount: fields.guestCount, updatedAt: fields.history[0].at },
    createdAt: fields.history[0].at,
    updatedAt: fields.history[fields.history.length - 1].at
  });

  const events = [
    event("E01", {
      title: "Rafi & Nabila Wedding Reception",
      eventType: "wedding",
      eventDate: onDay(30, 19),
      division: "Dhaka",
      venue: "Shapla Convention Hall, Mirpur 1, Dhaka",
      guestCount: 150,
      budget: 800000,
      organizers: ["Arif Hossain", "Mitu Rahman", "Sabbir Ahmed"],
      menu: menu(101, 150, [
        ["Mutton kacchi biryani", "main", 0.4, "kg", ["halal"]],
        ["Chicken roast", "main", 1, "piece", ["halal", "gluten_free"]],
        ["Mixed vegetable curry", "side", 0.15, "kg", ["vegetarian", "vegan", "halal", "gluten_free"]],
        ["Borhani", "drink", 0.25, "litre", ["vegetarian", "halal"]],
        ["Firni", "dessert", 1, "bowl", ["vegetarian", "halal", "gluten_free"]]
      ]),
      dietaryRequirements: ["All meat must be halal", "Keep one vegetarian dish for elderly guests"],
      status: "published",
      invitation: {
        template: "floral",
        message: "Assalamu Alaikum {guest}! You are warmly invited to {title} on {date} at {venue}. Kindly reply by {deadline}.",
        rsvpDeadline: onDay(20, 23, 59),
        updatedAt: at(-6)
      },
      rsvps: rsvps(1011, [
        ["Kamal Uddin", "kamal.uddin@example.com", "yes", 4, [], 5],
        ["Shirin Akter", "+8801711000202", "yes", 3, ["vegetarian"], 4],
        ["Rezaul Karim", "rezaul.karim@example.com", "no", 2, [], 4],
        ["Nasima Begum", "+8801811000404", "maybe", 2, ["diabetic"], 3],
        ["Tanjim Chowdhury", "tanjim@example.com", "yes", 2, ["gluten_free"], 2],
        ["Farzana Haque", "farzana.haque@example.com", "yes", 5, [], 1]
      ]),
      history: history(
        ["created", 8, "Event created as a draft."],
        ["invitation_updated", 6, undefined, [{ field: "template", from: null, to: "floral" }]],
        ["status_changed", 6, undefined, statusChange("draft", "published")]
      )
    }),
    event("E02", {
      title: "Ayaan's 5th Birthday Party",
      eventType: "birthday",
      eventDate: onDay(14, 17),
      division: "Chattogram",
      venue: "Rooftop Garden, GEC Circle, Chattogram",
      guestCount: 40,
      budget: 60000,
      organizers: ["Nadia Islam", "Imran Hossain"],
      menu: menu(111, 40, [
        ["Chicken fried rice", "main", 0.25, "kg", ["halal"]],
        ["Chocolate cake slice", "dessert", 1, "piece", ["vegetarian"]],
        ["Mango juice", "drink", 0.3, "litre", ["vegetarian", "vegan", "gluten_free"]]
      ]),
      dietaryRequirements: ["No nuts in the cake (two children have nut allergies)"],
      status: "draft",
      history: history(["created", 2, "Event created as a draft."])
    }),
    event("E03", {
      title: "Annual Iftar Mahfil",
      eventType: "religious",
      eventDate: onDay(-10, 18),
      division: "Sylhet",
      venue: "Zindabazar Community Hall, Sylhet",
      guestCount: 200,
      budget: 120000,
      organizers: ["Abdul Malek", "Rina Sultana"],
      menu: menu(121, 200, [
        ["Iftar food pack", "main", 1, "packet", ["halal"]],
        ["Dates", "snack", 0.05, "kg", ["vegan", "halal", "gluten_free"]]
      ]),
      status: "completed",
      invitation: {
        template: "classic",
        message: "Dear {guest}, please join us for {title} on {date} at {venue}.",
        rsvpDeadline: onDay(-15, 23, 59),
        updatedAt: at(-25)
      },
      rsvps: rsvps(1031, [
        ["Jahanara Khatun", "+8801911000301", "yes", 6, [], 18],
        ["Moinul Islam", "moinul@example.com", "yes", 4, ["diabetic"], 17]
      ]),
      history: history(
        ["created", 30, "Event created as a draft."],
        ["invitation_updated", 25],
        ["status_changed", 25, undefined, statusChange("draft", "published")],
        ["status_changed", 9, undefined, statusChange("published", "completed")]
      )
    }),
    event("E04", {
      title: "Team Picnic at Puthia",
      eventType: "corporate",
      eventDate: onDay(7, 9),
      division: "Rajshahi",
      venue: "Puthia Rajbari grounds, Rajshahi",
      guestCount: 60,
      budget: 90000,
      organizers: ["Shafiq Rahman", "Tania Akter"],
      menu: menu(141, 60, [["Chicken khichuri", "main", 0.3, "kg", ["halal"]]]),
      status: "cancelled",
      cancellationReason: "Heavy rain is forecast for the whole week.",
      history: history(
        ["created", 12, "Event created as a draft."],
        ["status_changed", 3, "Heavy rain is forecast for the whole week.", statusChange("draft", "cancelled")]
      )
    }),
    event("E05", {
      title: "Winter Pitha Utsob",
      eventType: "community",
      eventDate: onDay(-1, 16),
      division: "Khulna",
      venue: "Shib Bari Mor Community Ground, Khulna",
      guestCount: 80,
      budget: 40000,
      organizers: ["Mahmudul Hasan", "Sharmin Nahar", "Rakib Hossain"],
      menu: menu(151, 80, [
        ["Bhapa pitha", "snack", 2, "piece", ["vegetarian", "gluten_free"]],
        ["Chitoi pitha", "snack", 2, "piece", ["vegetarian", "vegan", "gluten_free"]],
        ["Milk tea", "drink", 0.2, "litre", ["vegetarian"]]
      ]),
      status: "published",
      invitation: {
        template: "minimal",
        message: "Hello {guest}, come and enjoy {title} on {date} at {venue}. Please RSVP by {deadline}.",
        rsvpDeadline: onDay(-3, 23, 59),
        updatedAt: at(-12)
      },
      rsvps: rsvps(1051, [
        ["Selina Parvin", "+8801511000501", "yes", 4, [], 6],
        ["Habibur Rahman", "habib@example.com", "yes", 3, ["diabetic"], 5],
        ["Lipi Saha", "lipi.saha@example.com", "maybe", 2, ["vegan"], 4]
      ]),
      history: history(
        ["created", 14, "Event created as a draft."],
        ["invitation_updated", 12],
        ["status_changed", 12, undefined, statusChange("draft", "published")]
      )
    })
  ];

  const expense = (key, eventKey, fields) => ({
    _id: X[key],
    seedKey: `a03-event-expense-${key.toLowerCase()}`,
    event: E[eventKey],
    notes: "",
    ...fields,
    createdAt: fields.incurredOn,
    updatedAt: fields.incurredOn
  });
  const equal = (amount, members) => {
    const each = Math.floor((amount * 100) / members.length);
    let left = amount * 100 - each * members.length;
    return members.map((member) => ({ member, amount: (each + (left-- > 0 ? 1 : 0)) / 100 }));
  };
  const e01 = events[0].organizers;

  const expenses = [
    expense("X01", "E01", { title: "Convention hall advance", category: "venue", amount: 200000, paidBy: "Arif Hossain", splitType: "equal", shares: equal(200000, e01), incurredOn: at(-7) }),
    expense("X02", "E01", {
      title: "Stage and floral decoration", category: "decoration", amount: 85000, paidBy: "Mitu Rahman", splitType: "custom",
      shares: [{ member: "Arif Hossain", amount: 25000 }, { member: "Mitu Rahman", amount: 30000 }, { member: "Sabbir Ahmed", amount: 30000 }],
      incurredOn: at(-5), notes: "Bride's side asked for extra flowers."
    }),
    expense("X03", "E01", {
      title: "Guest transport (2 microbuses)", category: "transport", amount: 18000, paidBy: "Sabbir Ahmed", splitType: "percentage",
      shares: [{ member: "Arif Hossain", percent: 50, amount: 9000 }, { member: "Mitu Rahman", percent: 25, amount: 4500 }, { member: "Sabbir Ahmed", percent: 25, amount: 4500 }],
      incurredOn: at(-4)
    }),
    expense("X04", "E01", { title: "Catering advance", category: "food", amount: 150000, paidBy: "Arif Hossain", splitType: "equal", shares: equal(150000, e01), incurredOn: at(-3) }),
    expense("X05", "E03", { title: "Iftar food packs (200)", category: "food", amount: 95000, paidBy: "Abdul Malek", splitType: "equal", shares: equal(95000, events[2].organizers), incurredOn: at(-11) }),
    expense("X06", "E03", { title: "Community hall rent", category: "venue", amount: 30000, paidBy: "Rina Sultana", splitType: "equal", shares: equal(30000, events[2].organizers), incurredOn: at(-12) }),
    expense("X07", "E05", { title: "Rice flour, jaggery and coconut", category: "food", amount: 12000, paidBy: "Sharmin Nahar", splitType: "equal", shares: equal(12000, events[4].organizers), incurredOn: at(-2) })
  ];

  const contribution = (key, eventKey, fields) => {
    const doc = {
      _id: C[key],
      seedKey: `a03-event-contribution-${key.toLowerCase()}`,
      event: E[eventKey],
      pledgedAmount: null,
      itemDescription: null,
      estimatedValue: null,
      status: "pledged",
      receivedAmount: null,
      paymentMethod: null,
      receivedAt: null,
      cancellationReason: null,
      note: "",
      ...fields,
      createdAt: fields.pledgedAt,
      updatedAt: fields.receivedAt || fields.pledgedAt
    };
    return { ...doc, dedupeKey: Contribution.dedupeKeyFor(doc) };
  };

  const contributions = [
    contribution("C01", "E01", { contributorName: "Jamal Hossain", contributorType: "family", kind: "cash", pledgedAmount: 50000, pledgedAt: at(-6), note: "Groom's uncle" }),
    contribution("C02", "E01", {
      contributorName: "Rahman Sweets & Bakery", contributorType: "sponsor", kind: "sponsorship", pledgedAmount: 30000, pledgedAt: at(-6),
      status: "received", receivedAmount: 30000, paymentMethod: "bank_transfer", receivedAt: at(-2)
    }),
    contribution("C03", "E01", { contributorName: "Lutfa Begum", contributorType: "family", kind: "in_kind", itemDescription: "20 kg chinigura aromatic rice", estimatedValue: 3200, pledgedAt: at(-5) }),
    contribution("C04", "E01", {
      contributorName: "Kamal Uddin", contributorType: "friend", kind: "cash", pledgedAmount: 10000, pledgedAt: at(-5),
      status: "received", receivedAmount: 8000, paymentMethod: "mobile_banking", receivedAt: at(-1), note: "Rest promised on the wedding day"
    }),
    contribution("C05", "E01", {
      contributorName: "Hasan Mahmud", contributorType: "friend", kind: "cash", pledgedAmount: 5000, pledgedAt: at(-4),
      status: "cancelled", cancellationReason: "Contributor is travelling abroad."
    }),
    contribution("C06", "E03", {
      contributorName: "Sylhet Youth Club", contributorType: "organization", kind: "in_kind", itemDescription: "300 packets of dates", estimatedValue: 15000,
      pledgedAt: at(-20), status: "received", receivedAt: at(-11)
    })
  ];

  return { events, expenses, contributions };
}

async function writeAll(Model, docs, reset) {
  const counts = { inserted: 0, reset: 0, skipped: 0, blocked: 0 };
  for (const doc of docs) {
    try {
      if (reset) {
        const r = await Model.replaceOne({ _id: doc._id, seedKey: doc.seedKey }, doc, { upsert: true, timestamps: false });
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
      console.warn(`  ! ${Model.modelName} ${doc._id} not written: a record with the same unique key exists that this seed does not own.`);
    }
  }
  return counts;
}

async function seedEvent({ reset = false, now = new Date(), log = console.log } = {}) {
  await Promise.all([Event.init(), Expense.init(), Contribution.init(), User.init()]);
  const host = await ensureDemoHost();
  const data = buildSeedData(now, host._id);
  const summary = {
    events: await writeAll(Event, data.events, reset),
    expenses: await writeAll(Expense, data.expenses, reset),
    contributions: await writeAll(Contribution, data.contributions, reset),
    removedTestRecords: 0
  };

  // Seeded events written before events had owners get the demo host.
  await Event.updateMany(
    { _id: { $in: Object.values(IDS.events) }, seedKey: { $exists: true }, owner: { $exists: false } },
    { $set: { owner: host._id } },
    { timestamps: false }
  );

  if (reset) {
    // Expenses and contributions added by API testing to the SEEDED events are reset with them.
    // Events you created yourself, and anything linked to them, are never touched.
    const seededEvents = { $in: Object.values(IDS.events) };
    const [x, c] = await Promise.all([
      Expense.deleteMany({ event: seededEvents, _id: { $nin: Object.values(IDS.expenses) } }),
      Contribution.deleteMany({ event: seededEvents, _id: { $nin: Object.values(IDS.contributions) } })
    ]);
    summary.removedTestRecords = x.deletedCount + c.deletedCount;
  }

  for (const [name, c] of Object.entries(summary)) {
    if (typeof c === "object") log(`  ${name}: ${c.inserted} inserted, ${c.reset} reset, ${c.skipped} already present (left unchanged), ${c.blocked} blocked`);
  }
  if (reset) log(`  test expenses/contributions on seeded events removed: ${summary.removedTestRecords}`);
  return summary;
}

function printIdGuide(log = console.log) {
  const rows = [
    ["publishedEventId", IDS.events.E01, "published wedding, RSVPs open - RSVP, food plan, expenses, contributions"],
    ["draftEventId", IDS.events.E02, "draft birthday, no invitation - edit, invitation, publish"],
    ["completedEventId", IDS.events.E03, "completed iftar - locked for edits, over budget"],
    ["cancelledEventId", IDS.events.E04, "cancelled picnic - no expenses or pledges allowed"],
    ["pastEventId", IDS.events.E05, "published, held yesterday, RSVPs closed - mark completed"],
    ["pledgedContributionId", IDS.contributions.C01, "cash pledge on E01 - mark received"],
    ["receivedContributionId", IDS.contributions.C02, "already received - 409 on update"],
    ["inKindContributionId", IDS.contributions.C03, "in-kind pledge on E01 (rice)"],
    ["cancelledContributionId", IDS.contributions.C05, "cancelled pledge - 409 on update"]
  ];
  log(`\nLog in as ${DEMO_HOST.email} (POST /api/auth/login) to use these events.`);
  log("Ids for Postman (already filled in the EVENT environment file):");
  for (const [name, id, purpose] of rows) log(`  ${name.padEnd(26)} ${id}  ${purpose}`);
}

async function main() {
  const reset = process.argv.includes("--reset");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to database '${mongoose.connection.name}'.`);
  console.log(reset
    ? "Mode: --reset (restores ONLY records created by this seed to their starting state)"
    : "Mode: insert missing records only (existing records are left unchanged)");
  await seedEvent({ reset });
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

module.exports = { IDS, DEMO_HOST, buildSeedData, seedEvent };
