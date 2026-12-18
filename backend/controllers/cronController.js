// #87 Scheduled pickup reminders. Call GET /api/cron/pickup-reminders with
// "Authorization: Bearer $CRON_SECRET" (Vercel Cron does this automatically when CRON_SECRET is
// set). Each pickup is claimed for a reminder kind before the message is sent, so running the
// job twice never sends the same reminder twice.
const { timingSafeEqual } = require("node:crypto");
const Pickup = require("../models/Pickup");
const { notifyReminder } = require("../utils/pickupNotify");
const { ApiError } = require("../utils/apiResponse");

const MINUTE = 60 * 1000;
const POPULATE = [
  { path: "collector", select: "name user" },
  { path: "coordinator", select: "name" },
  { path: "reservation", select: "listing" }
];

function secretMatches(provided) {
  const expected = (process.env.CRON_SECRET || "").trim();
  const given = typeof provided === "string" ? provided.trim() : "";
  if (!expected || !given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

function requireCronSecret(req) {
  if (!(process.env.CRON_SECRET || "").trim()) {
    throw new ApiError(503, "CRON_NOT_SET_UP", "Add CRON_SECRET to backend/.env to run reminders.");
  }
  const header = req.get("authorization") || "";
  const provided = header.startsWith("Bearer ") ? header.slice("Bearer ".length) : "";
  if (!secretMatches(provided)) {
    throw new ApiError(401, "CRON_BAD_SECRET", "The cron secret is missing or wrong.");
  }
}

// The windows are checked against one `now`, so a slow run cannot shift the rules halfway through.
function reminderFilters(now) {
  const in15Minutes = new Date(now.getTime() + 15 * MINUTE);
  const inOneHour = new Date(now.getTime() + 60 * MINUTE);
  return {
    collector_window: {
      status: "assigned",
      collector: { $ne: null },
      pickupWindowStart: { $gt: now, $lte: in15Minutes }
    },
    not_collected: {
      status: "assigned",
      collector: { $ne: null },
      pickupWindowEnd: { $gt: now, $lte: inOneHour }
    },
    unassigned: {
      status: "pending",
      collector: null,
      pickupWindowStart: { $lte: inOneHour },
      pickupWindowEnd: { $gt: now }
    },
    late: {
      status: { $in: ["pending", "assigned"] },
      $or: [
        { pickupWindowEnd: { $lte: now } },
        { pickupWindowEnd: null, scheduledPickupTime: { $lte: now } }
      ]
    }
  };
}

// Finds candidates, claims each one with one conditional update, and then sends. The claim is
// what guarantees "once": even a concurrent run cannot claim the same pickup for the same kind.
async function runKind(kind, filter) {
  const candidates = await Pickup.find({
    ...filter,
    active: true,
    remindersSent: { $ne: kind }
  }).select("_id").limit(200).lean();

  let sent = 0;
  for (const candidate of candidates) {
    const pickup = await Pickup.findOneAndUpdate(
      { _id: candidate._id, ...filter, active: true, remindersSent: { $ne: kind } },
      { $addToSet: { remindersSent: kind } },
      { new: true }
    ).populate(POPULATE);
    if (!pickup) continue;
    await notifyReminder(pickup, kind);
    sent += 1;
  }
  return sent;
}

// GET /api/cron/pickup-reminders
async function runPickupReminders(req, res) {
  requireCronSecret(req);
  const now = new Date();
  const filters = reminderFilters(now);
  const sent = {};
  for (const kind of Pickup.REMINDER_KINDS) {
    sent[kind] = await runKind(kind, filters[kind]);
  }
  res.json({ success: true, data: { at: now.toISOString(), sent } });
}

module.exports = { runPickupReminders, requireCronSecret };
