// Donation and waste history: who sees which records, the search and filters, and the totals.
// Everything is decided here on the server; the page only shows what comes back.
const Delivery = require("../models/Delivery");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const { outcomeOf, roundAmount } = require("./foodOutcome");
const { isValidDateString, addDays } = require("./availability");
const mongoose = require("mongoose");

// The kinds a user can filter by, and the part each one needs above 0.
// "donated" is every delivered record, so it needs no part.
const KIND_PARTS = { donated: null, accepted: "accepted", distributed: "distributed", wasted: "disposed" };
const HISTORY_KINDS = Object.freeze(Object.keys(KIND_PARTS));
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 50;
const MAX_SEARCH = 120;

const textOf = (value) => (typeof value === "string" ? value.trim() : "");

// A search is a literal food name, not a regular expression typed by the user.
const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// A whole number from 1 to `max`, the fallback when left out, or null when it isn't allowed.
function readPageNumber(value, fallback, max = null) {
  if (value === undefined || value === null || value === "") return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number < 1 || (max && number > max)) return null;
  return number;
}

// Checks the history query string: search, dates, kind and pages.
//   query: { q, from, to, kind, page, limit }   dates are Dhaka days, "YYYY-MM-DD"
// Returns { error } with a message for the screen, or { params } ready to use.
function readHistoryQuery(query = {}) {
  const input = query && typeof query === "object" && !Array.isArray(query) ? query : {};

  const search = textOf(input.q !== undefined ? input.q : input.search);
  if (search.length > MAX_SEARCH) return { error: `Keep the search to ${MAX_SEARCH} characters.` };

  const from = textOf(input.from);
  const to = textOf(input.to);
  if (from && !isValidDateString(from)) return { error: "The start date must be a real day, written YYYY-MM-DD." };
  if (to && !isValidDateString(to)) return { error: "The end date must be a real day, written YYYY-MM-DD." };
  if (from && to && from > to) return { error: "The start date can't be after the end date." };

  const kind = textOf(input.kind);
  if (kind && !HISTORY_KINDS.includes(kind)) {
    return { error: `Choose a kind of history: ${HISTORY_KINDS.join(", ")}.` };
  }

  const page = readPageNumber(input.page, 1);
  if (page === null) return { error: "The page must be a whole number of 1 or more." };
  const limit = readPageNumber(input.limit, DEFAULT_LIMIT, MAX_LIMIT);
  if (limit === null) return { error: `The page size must be a whole number from 1 to ${MAX_LIMIT}.` };

  return { params: { search, from, to, kind, page, limit } };
}

// The owner id as an ObjectId. find() casts a string for us, but aggregate() does not, so the
// totals must match the same type as the records.
const ownerId = (user) => (mongoose.isValidObjectId(user._id) ? new mongoose.Types.ObjectId(String(user._id)) : user._id);

// The database filter for this user and these params, or null when the user may not see history.
//   admin -> everything   coordinator -> what they received   donor or host -> their own food
function historyFilterFor(user, params) {
  if (!user) return null;

  const filter = { deliveredAt: { $ne: null } };
  if (user.role === "admin") {
    // No owner condition.
  } else if (user.role === "coordinator") {
    if (user.status !== "active") return null;
    filter.coordinator = ownerId(user);
  } else if (FOOD_POSTER_ROLES.includes(user.role)) {
    filter.donor = ownerId(user);
  } else {
    return null;
  }

  if (params.search) filter.foodName = new RegExp(escapeRegex(params.search), "i");

  if (params.from) filter.deliveredAt.$gte = new Date(`${params.from}T00:00:00+06:00`);
  // The end day is included: everything before the next Dhaka day.
  if (params.to) filter.deliveredAt.$lt = new Date(`${addDays(params.to, 1)}T00:00:00+06:00`);

  const part = KIND_PARTS[params.kind];
  if (part) filter[`quantities.${part}`] = { $gt: 0 };

  return filter;
}

const person = (user) => (user && user.name !== undefined ? { _id: user._id, name: user.name } : null);

// One row for the history list: the numbers and names a screen shows, never emails or phone numbers.
function historyRow(delivery) {
  const outcome = outcomeOf(delivery);
  return {
    _id: delivery._id,
    pickup: delivery.pickup,
    foodName: delivery.foodName,
    unit: delivery.unit,
    delivered: outcome.delivered,
    deliveredAt: delivery.deliveredAt,
    category: outcome.category,
    status: outcome.status,
    donor: person(delivery.donor),
    coordinator: person(delivery.coordinator),
    parts: outcome.parts,
    remaining: outcome.remaining
  };
}

// The totals per unit. Amounts are never added across units: 20 kg and 10 plates stay apart.
async function historyTotals(filter) {
  const rows = await Delivery.aggregate([
    { $match: filter },
    {
      $group: {
        _id: "$unit",
        records: { $sum: 1 },
        delivered: { $sum: "$deliveredQuantity" },
        accepted: { $sum: { $ifNull: ["$quantities.accepted", 0] } },
        distributed: { $sum: { $ifNull: ["$quantities.distributed", 0] } },
        wasted: { $sum: { $ifNull: ["$quantities.disposed", 0] } }
      }
    },
    { $sort: { _id: 1 } }
  ]);
  return rows.map(({ _id, records, delivered, accepted, distributed, wasted }) => ({
    unit: _id,
    records,
    delivered: roundAmount(delivered),
    accepted: roundAmount(accepted),
    distributed: roundAmount(distributed),
    wasted: roundAmount(wasted)
  }));
}

// One page of the history this user may see, newest delivery first, with totals per unit.
// Returns { error }, { forbidden: true }, or { page, limit, total, pages, totals, records }.
async function historyPage(user, query = {}) {
  const parsed = readHistoryQuery(query);
  if (parsed.error) return parsed;
  const filter = historyFilterFor(user, parsed.params);
  if (!filter) return { forbidden: true };

  const { page, limit } = parsed.params;
  const [records, total, totals] = await Promise.all([
    Delivery.find(filter)
      .sort({ deliveredAt: -1, _id: -1 })
      .skip((page - 1) * limit)
      .limit(limit)
      .populate([
        { path: "donor", select: "name" },
        { path: "coordinator", select: "name" }
      ]),
    Delivery.countDocuments(filter),
    historyTotals(filter)
  ]);

  return {
    page,
    limit,
    total,
    pages: Math.ceil(total / limit),
    totals,
    records: records.map(historyRow)
  };
}

module.exports = {
  HISTORY_KINDS,
  MAX_LIMIT,
  readHistoryQuery,
  historyFilterFor,
  historyTotals,
  historyPage
};
