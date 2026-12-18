// My impact: what a donor's (or a host's) shared food has done, from real delivered records only.
// It reads the same delivery records and the same outcome numbers as the food history (#99), so the
// two pages always agree. Amounts are never added across units: 20 kg and 10 plates stay apart.
const mongoose = require("mongoose");
const Delivery = require("../models/Delivery");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const { outcomeOf, roundAmount } = require("./foodOutcome");
const { dhakaDateOf } = require("./availability");

// How many months, and how many recent deliveries, the page shows.
const MONTHS_SHOWN = 12;
const RECENT_SHOWN = 10;

const ownerId = (user) => (mongoose.isValidObjectId(user._id) ? new mongoose.Types.ObjectId(String(user._id)) : user._id);

// One delivery in the words the page shows. Names only, never emails or phone numbers.
function recentRow(delivery, outcome) {
  return {
    _id: delivery._id,
    pickup: delivery.pickup,
    foodName: delivery.foodName,
    unit: delivery.unit,
    delivered: outcome.delivered,
    deliveredAt: delivery.deliveredAt,
    category: outcome.category,
    status: outcome.status,
    receiver: delivery.coordinator && delivery.coordinator.name !== undefined ? delivery.coordinator.name : null
  };
}

// Adds one delivery's amounts to the running totals for its unit.
function addTo(byUnit, unit, outcome) {
  const total = byUnit.get(unit) || { unit, deliveries: 0, delivered: 0, accepted: 0, distributed: 0, wasted: 0 };
  total.deliveries += 1;
  total.delivered = roundAmount(total.delivered + outcome.delivered);
  total.accepted = roundAmount(total.accepted + outcome.parts.accepted);
  total.distributed = roundAmount(total.distributed + outcome.parts.distributed);
  total.wasted = roundAmount(total.wasted + outcome.parts.disposed);
  byUnit.set(unit, total);
}

// GET /api/impact/mine for a donor or host. Returns { forbidden: true } for anyone else.
//   summary: deliveries (pickups completed), organizations reached, people served (street outreach)
//   totals:  per unit, delivered / accepted / handed out / thrown away
//   months:  the latest months with deliveries, newest first, each with its per-unit amounts
//   recent:  the latest deliveries
async function impactFor(user) {
  if (!user || !FOOD_POSTER_ROLES.includes(user.role)) return { forbidden: true };

  const deliveries = await Delivery.find({ donor: ownerId(user), deliveredAt: { $ne: null } })
    .sort({ deliveredAt: -1, _id: -1 })
    .populate("coordinator", "name")
    .lean();

  const totals = new Map();
  const months = new Map();
  const organizations = new Set();
  let peopleServed = 0;
  const recent = [];

  for (const delivery of deliveries) {
    const outcome = outcomeOf(delivery);
    if (!outcome.recorded) continue;
    addTo(totals, outcome.unit, outcome);

    const month = dhakaDateOf(delivery.deliveredAt).slice(0, 7);
    if (!months.has(month)) months.set(month, { month, deliveries: 0, byUnit: new Map() });
    const entry = months.get(month);
    entry.deliveries += 1;
    addTo(entry.byUnit, outcome.unit, outcome);

    const coordinatorId = delivery.coordinator && (delivery.coordinator._id || delivery.coordinator);
    if (coordinatorId) organizations.add(String(coordinatorId));
    peopleServed += outcome.peopleServed || 0;
    if (recent.length < RECENT_SHOWN) recent.push(recentRow(delivery, outcome));
  }

  // Units are never compared by amount (60 packets isn't more than 57 kg): the unit used by the
  // most deliveries comes first, then the larger amount, then the unit's name.
  const byAmount = (a, b) => (b.deliveries || 0) - (a.deliveries || 0) || b.delivered - a.delivered || a.unit.localeCompare(b.unit);
  return {
    summary: {
      deliveries: [...totals.values()].reduce((sum, total) => sum + total.deliveries, 0),
      organizations: organizations.size,
      peopleServed
    },
    totals: [...totals.values()].sort(byAmount),
    // Deliveries are newest first, so the months already are.
    months: [...months.values()].slice(0, MONTHS_SHOWN).map((entry) => ({
      month: entry.month,
      deliveries: entry.deliveries,
      totals: [...entry.byUnit.values()].sort(byAmount).map(({ unit, delivered }) => ({ unit, delivered }))
    })),
    recent
  };
}

module.exports = { MONTHS_SHOWN, RECENT_SHOWN, impactFor };
