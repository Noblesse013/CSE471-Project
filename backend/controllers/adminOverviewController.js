// The admin's overview of the whole platform: who uses it (by role and status), what each kind of
// user is doing (events, vendor profiles, surplus food) and the latest activity. Admins only
// (routes/api/adminRoutes.js). Counts only: no private files, documents or passwords.
const User = require("../models/User");
const Event = require("../models/Event");
const Provider = require("../models/Provider");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const Reservation = require("../models/Reservation");

const { CONTINUOUS_UNITS } = require("../utils/units");

const DAY = 24 * 60 * 60 * 1000;
// The activity log: the latest of each kind (sign-ups, food posts, reservations, events), merged.
// The dashboard filters it by kind, role and text, so each kind gets its own share.
const RECENT_PER_KIND = 25;

// [{ _id: "host", n: 3 }, …] -> { host: 3, … }, with every expected key present (0 if none).
function tally(rows, keys) {
  const out = Object.fromEntries(keys.map((key) => [key, 0]));
  for (const row of rows) if (row._id !== null && row._id !== undefined) out[row._id] = row.n;
  return out;
}
const countBy = (Model, field, match = {}) => Model.aggregate([{ $match: match }, { $group: { _id: `$${field}`, n: { $sum: 1 } } }]);

// Weighed food in kg (g counts as 1/1000 kg). Counted units (plates, boxes…) are listed separately.
function foodAmounts(rows) {
  let kg = 0;
  const counted = {};
  for (const { _id: unit, total } of rows) {
    if (unit === "kg") kg += total;
    else if (unit === "g") kg += total / 1000;
    else if (unit === "litre" || unit === "ml") counted.litre = (counted.litre || 0) + (unit === "ml" ? total / 1000 : total);
    else counted[unit] = (counted[unit] || 0) + total;
  }
  const round = (n) => Math.round(n * 100) / 100;
  return { kg: round(kg), other: Object.fromEntries(Object.entries(counted).map(([unit, n]) => [unit, round(n)])) };
}

// "20 kg", "1 plate", "15 plates", "25 meal boxes".
function amountText(quantity, unit) {
  if (CONTINUOUS_UNITS.includes(unit)) return `${quantity} ${unit}`;
  const word = unit.replace("_", " ");
  if (quantity === 1) return `1 ${word}`;
  return `${quantity} ${/(x|ch|sh|s)$/.test(word) ? `${word}es` : `${word}s`}`;
}

// Per day for the last `days` days (Dhaka dates, oldest first, every day present):
// [{ date: "2026-12-05", n: 3 }, …]
const TIMELINE_DAYS = 14;
const dhakaDate = (date) => new Date(date.getTime() + 6 * 60 * 60 * 1000).toISOString().slice(0, 10);
async function perDay(Model, now, days = TIMELINE_DAYS) {
  // From midnight (Dhaka) on the first day shown, so every counted item falls on a listed day.
  const since = new Date(`${dhakaDate(new Date(now - (days - 1) * DAY))}T00:00:00+06:00`);
  const rows = await Model.aggregate([
    { $match: { createdAt: { $gte: since } } },
    { $group: { _id: { $dateToString: { format: "%Y-%m-%d", date: "$createdAt", timezone: "Asia/Dhaka" } }, n: { $sum: 1 } } }
  ]);
  const byDate = new Map(rows.map((r) => [r._id, r.n]));
  return Array.from({ length: days }, (_, i) => {
    const date = dhakaDate(new Date(now - (days - 1 - i) * DAY));
    return { date, n: byDate.get(date) || 0 };
  });
}

// GET /api/admin/overview
async function getOverview(req, res) {
  const now = new Date();
  const weekAgo = new Date(now - 7 * DAY);

  const [
    roles, statuses, coordinatorTypes, pendingByRole, newThisWeek, totalUsers,
    eventStatuses, upcomingEvents, rsvpTotals,
    credentials, packageTotals,
    listingStatuses, openListings, expiredListings, openOnly, partlyOnly,
    requestStatuses, openRequests,
    reservationStatuses, reservedFood,
    recentUsers, recentListings, recentReservations, recentEvents,
    signupsPerDay, postsPerDay, reservationsPerDay, eventsPerDay
  ] = await Promise.all([
    countBy(User, "role"),
    countBy(User, "status"),
    countBy(User, "coordinatorType", { role: "coordinator" }),
    countBy(User, "role", { status: "pending" }),
    User.countDocuments({ createdAt: { $gte: weekAgo } }),
    User.countDocuments(),

    countBy(Event, "status"),
    Event.countDocuments({ eventDate: { $gte: now }, status: { $in: ["draft", "published"] } }),
    Event.aggregate([
      { $unwind: "$rsvps" },
      { $group: { _id: "$rsvps.response", replies: { $sum: 1 }, people: { $sum: "$rsvps.partySize" } } }
    ]),

    countBy(Provider, "credential.status"),
    Provider.aggregate([
      { $unwind: "$packages" },
      { $group: { _id: "$packages.isActive", n: { $sum: 1 } } }
    ]),

    countBy(FoodListing, "status"),
    FoodListing.countDocuments({ status: { $in: FoodListing.ACTIVE_STATUSES }, pickupEnd: { $gt: now } }),
    FoodListing.countDocuments({ status: { $in: FoodListing.ACTIVE_STATUSES }, pickupEnd: { $lte: now } }),
    FoodListing.countDocuments({ status: "open", pickupEnd: { $gt: now } }),
    FoodListing.countDocuments({ status: "partially_reserved", pickupEnd: { $gt: now } }),

    countBy(FoodRequest, "status"),
    FoodRequest.countDocuments({ status: { $in: FoodRequest.OPEN_STATUSES }, deadline: { $gt: now } }),

    countBy(Reservation, "status"),
    Reservation.aggregate([
      { $match: { status: { $in: ["active", "completed"] } } },
      { $group: { _id: "$unit", total: { $sum: "$quantity" } } }
    ]),

    User.find().sort({ createdAt: -1 }).limit(RECENT_PER_KIND).select("name role coordinatorType status createdAt").lean(),
    FoodListing.find().sort({ createdAt: -1 }).limit(RECENT_PER_KIND).select("title quantity unit donor createdAt").populate("donor", "name role").lean(),
    Reservation.find().sort({ createdAt: -1 }).limit(RECENT_PER_KIND)
      .select("quantity unit status listing coordinator createdAt")
      .populate("listing", "title").populate("coordinator", "name").lean(),
    Event.find().sort({ createdAt: -1 }).limit(RECENT_PER_KIND).select("title eventType status owner createdAt").populate("owner", "name").lean(),

    perDay(User, now),
    perDay(FoodListing, now),
    perDay(Reservation, now),
    perDay(Event, now)
  ]);

  const rsvps = tally(rsvpTotals.map((r) => ({ _id: r._id, n: r.replies })), Event.RSVP_RESPONSES || ["yes", "no", "maybe"]);
  const comingRow = rsvpTotals.find((r) => r._id === "yes");
  const listingsByStatus = tally(listingStatuses, FoodListing.LISTING_STATUSES || ["open", "partially_reserved", "reserved", "cancelled"]);
  const requestsByStatus = tally(requestStatuses, FoodRequest.REQUEST_STATUSES || ["pending", "matched", "fulfilled", "cancelled"]);
  const packages = tally(packageTotals.map((p) => ({ _id: p._id ? "active" : "inactive", n: p.n })), ["active", "inactive"]);

  // One timeline of the latest things people did, newest first.
  const activity = [
    ...recentUsers.map((u) => ({
      at: u.createdAt, kind: "signup", role: u.role,
      text: `${u.name} joined as ${u.role === "coordinator" && u.coordinatorType ? `a coordinator (${u.coordinatorType})` : `a ${u.role}`}${u.status === "pending" ? ", waiting for approval" : ""}`
    })),
    ...recentListings.map((l) => ({
      at: l.createdAt, kind: "food_post", role: l.donor ? l.donor.role : "donor",
      text: `${l.donor ? l.donor.name : "A donor"} posted ${amountText(l.quantity, l.unit)} of ${l.title}`
    })),
    ...recentReservations.map((r) => ({
      at: r.createdAt, kind: "reservation", role: "coordinator",
      text: `${r.coordinator ? r.coordinator.name : "A coordinator"} reserved ${amountText(r.quantity, r.unit)} of ${r.listing ? r.listing.title : "a food post"}${r.status === "cancelled" ? " (later cancelled)" : ""}`
    })),
    ...recentEvents.map((e) => ({
      at: e.createdAt, kind: "event", role: "host",
      text: `${e.owner ? e.owner.name : "A host"} created the event ${e.title}`
    }))
  ].sort((a, b) => new Date(b.at) - new Date(a.at));

  res.json({
    success: true,
    data: {
      users: {
        total: totalUsers,
        newThisWeek,
        byRole: tally(roles, User.ROLES),
        byStatus: tally(statuses, User.USER_STATUSES),
        coordinators: tally(coordinatorTypes, ["orphanage", "outreach"]),
        pendingByRole: tally(pendingByRole, ["vendor", "coordinator"])
      },
      events: {
        total: Object.values(tally(eventStatuses, [])).reduce((a, b) => a + b, 0),
        byStatus: tally(eventStatuses, Event.EVENT_STATUSES),
        upcoming: upcomingEvents,
        rsvps: { ...rsvps, peopleComing: comingRow ? comingRow.people : 0 }
      },
      vendors: {
        total: Object.values(tally(credentials, [])).reduce((a, b) => a + b, 0),
        byCredential: tally(credentials, Provider.CREDENTIAL_STATUSES || ["not_submitted", "pending", "approved", "rejected"]),
        packages
      },
      food: {
        posts: {
          total: Object.values(listingsByStatus).reduce((a, b) => a + b, 0),
          openNow: openListings,
          partlyReserved: listingsByStatus.partially_reserved,
          fullyReserved: listingsByStatus.reserved,
          cancelled: listingsByStatus.cancelled,
          expired: expiredListings,
          // As shown to people (expired is worked out from the pickup time): adds up to total.
          byShownStatus: {
            open: openOnly,
            partly_reserved: partlyOnly,
            reserved: listingsByStatus.reserved,
            expired: expiredListings,
            cancelled: listingsByStatus.cancelled
          }
        },
        requests: {
          total: Object.values(requestsByStatus).reduce((a, b) => a + b, 0),
          waiting: openRequests,
          ...requestsByStatus
        },
        reservations: tally(reservationStatuses, Reservation.RESERVATION_STATUSES),
        reserved: foodAmounts(reservedFood)
      },
      activity,
      // For the dashboard's "last 14 days" charts.
      timeline: { days: TIMELINE_DAYS, signups: signupsPerDay, foodPosts: postsPerDay, reservations: reservationsPerDay, events: eventsPerDay }
    }
  });
}

module.exports = { getOverview };
