require("dotenv").config();

const mongoose = require("mongoose");
const Collector = require("../models/Collector");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");

const { ObjectId } = mongoose.Types;
const oid = (prefix, n) => new ObjectId(`${prefix}${String(n).padStart(20, "0")}`);

// Stable ids: rerunning never duplicates, and Postman variables can use them directly.
const IDS = {
  collectors: Object.fromEntries([1, 2, 3, 4, 5, 6].map((n) => [`C0${n}`, oid("a03c", n)])),
  pickups: Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((n) => [`P${String(n).padStart(2, "0")}`, oid("a03f", n)])),
  deliveries: Object.fromEntries([3, 4, 5, 6, 7, 8, 9, 10].map((n) => [`D${String(n).padStart(2, "0")}`, oid("a03d", n)]))
};

function buildSeedData(now = new Date()) {
  const at = (hours) => new Date(now.getTime() + hours * 60 * 60 * 1000);
  const { C01, C02, C03, C04, C05, C06 } = IDS.collectors;
  const P = IDS.pickups;
  const D = IDS.deliveries;

  const collectors = [
    { _id: C01, seedKey: "a03-collector-01", name: "Rahim Uddin", phone: "+8801700000101", email: "rahim.collector@example.com", serviceArea: "Gulshan", vehicleType: "motorbike", isActive: true, availability: "available", telegramChatId: "100000101" },
    { _id: C02, seedKey: "a03-collector-02", name: "Nusrat Jahan", phone: "+8801700000102", email: "nusrat.collector@example.com", serviceArea: "Mohammadpur", vehicleType: "bicycle", isActive: true, availability: "available" },
    { _id: C03, seedKey: "a03-collector-03", name: "Tanvir Hasan", phone: "+8801700000103", email: "tanvir.collector@example.com", serviceArea: "Uttara", vehicleType: "van", isActive: true, availability: "busy" },
    { _id: C04, seedKey: "a03-collector-04", name: "Farhana Akter", phone: "+8801700000104", email: "farhana.collector@example.com", serviceArea: "Mirpur", vehicleType: "car", isActive: true, availability: "off_duty" },
    { _id: C05, seedKey: "a03-collector-05", name: "Kamal Hossain", phone: "+8801700000105", email: "kamal.collector@example.com", serviceArea: "Uttara", vehicleType: "motorbike", isActive: false, availability: "available" },
    { _id: C06, seedKey: "a03-collector-06", name: "Sadia Islam", phone: "+8801700000106", email: "sadia.collector@example.com", serviceArea: "Banani", vehicleType: "car", isActive: true, availability: "available" }
  ].map((c) => ({ ...c, createdAt: at(-24 * 30), updatedAt: at(-24 * 30) }));

  const created = (h) => ({ type: "created", toStatus: "pending", at: at(h) });
  const assigned = (h, collector) => ({ type: "assigned", fromStatus: "pending", toStatus: "assigned", collector, at: at(h) });
  const moved = (h, from, to, collector) => ({ type: "status_changed", fromStatus: from, toStatus: to, collector, at: at(h) });

  const pickup = (key, fields) => ({
    _id: P[key],
    seedKey: `a03-pickup-${key.toLowerCase()}`,
    estimatedTravelMinutes: 45,
    instructions: "",
    collector: null,
    revisedArrivalTime: null,
    deliveredAt: null,
    cancellationReason: null,
    ...fields,
    createdAt: fields.activity[0].at,
    updatedAt: fields.activity[fields.activity.length - 1].at
  });

  const pickups = [
    pickup("P01", {
      foodName: "Vegetable khichuri", quantity: 25, unit: "meal_box",
      pickupLocation: "Green Leaf Restaurant, Road 27, Dhanmondi, Dhaka",
      destination: "Shishu Kollan Orphanage, Mohammadpur, Dhaka",
      scheduledPickupTime: at(24), instructions: "Bring insulated bags; ask for the kitchen manager.",
      status: "pending", activity: [created(-2)]
    }),
    pickup("P02", {
      foodName: "Fresh bread loaves", quantity: 40, unit: "piece",
      pickupLocation: "Daily Bake House, Road 11, Banani, Dhaka",
      destination: "Hope Shelter, Mirpur 10, Dhaka",
      scheduledPickupTime: at(30), status: "pending", activity: [created(-1)]
    }),
    pickup("P03", {
      foodName: "Chicken biryani", quantity: 30, unit: "plate",
      pickupLocation: "Spice Garden Restaurant, Gulshan 2, Dhaka",
      destination: "Sunrise Elderly Home, Badda, Dhaka",
      scheduledPickupTime: at(4), estimatedTravelMinutes: 40, collector: C01,
      instructions: "Use the rear service entrance.",
      status: "assigned", activity: [created(-5), assigned(-3, C01)]
    }),
    pickup("P04", {
      foodName: "Mixed vegetable curry", quantity: 18, unit: "tray",
      pickupLocation: "Cafe Aroma, Sector 7, Uttara, Dhaka",
      destination: "Uttara Community Kitchen, Sector 10, Dhaka",
      scheduledPickupTime: at(-1), estimatedTravelMinutes: 30, collector: C03,
      status: "collected", activity: [created(-8), assigned(-6, C03), moved(-0.8, "assigned", "collected", C03)]
    }),
    pickup("P05", {
      foodName: "Seasonal fruits", quantity: 15, unit: "kg",
      pickupLocation: "Fresh Mart, Banani 11, Dhaka",
      destination: "Notun Asha School, Korail, Dhaka",
      scheduledPickupTime: at(-2), estimatedTravelMinutes: 60, collector: C06,
      status: "in_transit",
      activity: [created(-10), assigned(-9, C06), moved(-1.9, "assigned", "collected", C06), moved(-1.5, "collected", "in_transit", C06)]
    }),
    pickup("P06", {
      foodName: "Dal and rice", quantity: 50, unit: "meal_box",
      pickupLocation: "Hotel Kasturi, Motijheel, Dhaka",
      destination: "Kamalapur Street Children Centre, Dhaka",
      scheduledPickupTime: at(-26), collector: C01, status: "delivered", deliveredAt: at(-25),
      activity: [created(-30), assigned(-28, C01), moved(-26, "assigned", "collected", C01), moved(-25.6, "collected", "in_transit", C01), moved(-25, "in_transit", "delivered", C01)]
    }),
    pickup("P07", {
      foodName: "Rice (uncooked)", quantity: 20, unit: "kg",
      pickupLocation: "Shwapno Warehouse, Tejgaon, Dhaka",
      destination: "Mirpur Women's Shelter, Mirpur 2, Dhaka",
      scheduledPickupTime: at(-50), collector: C02, status: "delivered", deliveredAt: at(-49),
      activity: [created(-54), assigned(-52, C02), moved(-50, "assigned", "collected", C02), moved(-49.5, "collected", "in_transit", C02), moved(-49, "in_transit", "delivered", C02)]
    }),
    pickup("P08", {
      foodName: "Chicken sandwiches", quantity: 60, unit: "piece",
      pickupLocation: "Coffee World, Road 7, Dhanmondi, Dhaka",
      destination: "Dhaka Medical Night Shelter, Dhaka",
      scheduledPickupTime: at(-46), collector: C02, status: "cancelled",
      cancellationReason: "Donor event was postponed; food was not prepared.",
      activity: [
        created(-50), assigned(-49, C02),
        { type: "cancelled", fromStatus: "assigned", toStatus: "cancelled", collector: C02, reason: "Donor event was postponed; food was not prepared.", at: at(-47) }
      ]
    }),
    pickup("P09", {
      foodName: "Pasteurised milk", quantity: 25, unit: "litre",
      pickupLocation: "Milk Vita Outlet, Mohakhali, Dhaka",
      destination: "Rainbow Day Care Centre, Tejgaon, Dhaka",
      scheduledPickupTime: at(-72), collector: C06, status: "delivered", deliveredAt: at(-71),
      activity: [created(-76), assigned(-74, C06), moved(-72, "assigned", "collected", C06), moved(-71.5, "collected", "in_transit", C06), moved(-71, "in_transit", "delivered", C06)]
    }),
    pickup("P10", {
      foodName: "Egg fried rice", quantity: 35, unit: "meal_box",
      pickupLocation: "Golden Dragon Restaurant, Banani, Dhaka",
      destination: "Shishu Kollan Orphanage, Mohammadpur, Dhaka",
      scheduledPickupTime: at(6), collector: C06, status: "assigned", revisedArrivalTime: at(8),
      activity: [
        created(-6), assigned(-4, C06),
        { type: "delay_reported", statusAtEvent: "assigned", collector: C06, reason: "Collector's car needs a tyre change before the trip.", revisedArrivalTime: at(8), at: at(-1) }
      ]
    })
  ];

  const delivery = (key, pickupKey, fields = {}) => ({
    _id: D[key],
    seedKey: `a03-delivery-${key.toLowerCase()}`,
    pickup: P[pickupKey],
    acceptanceStatus: "pending",
    receipt: null,
    disputes: [],
    ...fields
  });

  const deliveries = [
    delivery("D03", "P03", { createdAt: at(-3), updatedAt: at(-3) }),
    delivery("D04", "P04", { createdAt: at(-6), updatedAt: at(-6) }),
    delivery("D05", "P05", { createdAt: at(-9), updatedAt: at(-9) }),
    delivery("D06", "P06", { createdAt: at(-28), updatedAt: at(-28) }),
    delivery("D07", "P07", {
      acceptanceStatus: "accepted",
      receipt: { receivedQuantity: 20, unit: "kg", receiverName: "Salma Begum", receivedAt: at(-48.9), notes: "All sacks sealed and dry.", recordedAt: at(-48.9) },
      createdAt: at(-52), updatedAt: at(-48.9)
    }),
    delivery("D08", "P08", { createdAt: at(-49), updatedAt: at(-49) }),
    delivery("D09", "P09", {
      acceptanceStatus: "disputed",
      disputes: [{ _id: oid("a03e", 9), reason: "quality_issue", description: "Four bottles were warm and smelled sour on arrival.", status: "open", createdAt: at(-70.5) }],
      createdAt: at(-74), updatedAt: at(-70.5)
    }),
    delivery("D10", "P10", { createdAt: at(-4), updatedAt: at(-4) })
  ];

  return { collectors, pickups, deliveries };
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

async function seedAssignment03({ reset = false, now = new Date(), log = console.log } = {}) {
  await Promise.all([Collector.init(), Pickup.init(), Delivery.init()]);
  const data = buildSeedData(now);
  const summary = {
    collectors: await writeAll(Collector, data.collectors, reset),
    pickups: await writeAll(Pickup, data.pickups, reset),
    deliveries: await writeAll(Delivery, data.deliveries, reset),
    removedTestDeliveries: 0
  };

  if (reset) {
    // Deliveries created by API testing on seeded pickups (e.g. after assigning P01) are reset
    // with them. Records that are not linked to seeded pickups are never touched.
    const r = await Delivery.deleteMany({
      pickup: { $in: Object.values(IDS.pickups) },
      _id: { $nin: Object.values(IDS.deliveries) }
    });
    summary.removedTestDeliveries = r.deletedCount;
  }

  for (const [name, c] of Object.entries(summary)) {
    if (typeof c === "object") log(`  ${name}: ${c.inserted} inserted, ${c.reset} reset, ${c.skipped} already present (left unchanged), ${c.blocked} blocked`);
  }
  if (reset) log(`  test deliveries linked to seeded pickups removed: ${summary.removedTestDeliveries}`);
  return summary;
}

function printIdGuide(log = console.log) {
  const rows = [
    ["collectorId (available)", IDS.collectors.C02, "Nusrat Jahan - eligible"],
    ["altCollectorId (available)", IDS.collectors.C01, "Rahim Uddin - eligible"],
    ["busyCollectorId", IDS.collectors.C03, "Tanvir Hasan - busy (not eligible)"],
    ["offDutyCollectorId", IDS.collectors.C04, "Farhana Akter - off_duty (not eligible)"],
    ["inactiveCollectorId", IDS.collectors.C05, "Kamal Hossain - isActive=false"],
    ["pendingPickupId", IDS.pickups.P01, "pending - use for assignment + full lifecycle"],
    ["secondPendingPickupId", IDS.pickups.P02, "pending - ineligible collector test"],
    ["assignedPickupId", IDS.pickups.P03, "assigned - assignment/reminder previews"],
    ["collectedPickupId", IDS.pickups.P04, "collected"],
    ["inTransitPickupId", IDS.pickups.P05, "in_transit"],
    ["cancelledPickupId", IDS.pickups.P08, "cancelled - cancellation preview, terminal tests"],
    ["delayedPickupId", IDS.pickups.P10, "assigned with a reported delay - delay preview"],
    ["pickedUpDeliveryId", IDS.deliveries.D04, "picked_up - receipt/dispute rejected"],
    ["inTransitDeliveryId", IDS.deliveries.D05, "in_transit - receipt rejected"],
    ["deliveredDeliveryId", IDS.deliveries.D06, "delivered, no receipt - confirm receipt here"],
    ["receivedDeliveryId", IDS.deliveries.D07, "delivered + receipt - duplicate receipt, dispute after receipt"],
    ["disputedDeliveryId", IDS.deliveries.D09, "delivered + open dispute - duplicate dispute"]
  ];
  log("\nPostman environment variables (already pre-filled in the environment file):");
  for (const [name, id, purpose] of rows) log(`  ${name.padEnd(28)} ${id}  ${purpose}`);
}

async function main() {
  const reset = process.argv.includes("--reset");
  if (!process.env.MONGODB_URI) throw new Error("MONGODB_URI is missing. Add it to your .env file.");
  await mongoose.connect(process.env.MONGODB_URI);
  console.log(`Connected to database '${mongoose.connection.name}'.`);
  console.log(reset
    ? "Mode: --reset (restores ONLY records created by this seed to their starting state)"
    : "Mode: insert missing records only (existing records are left unchanged)");
  await seedAssignment03({ reset });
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

module.exports = { IDS, buildSeedData, seedAssignment03 };
