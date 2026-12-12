// #99 Donation and waste history (Round 5 foundation). One query builder for the history API, so
// the donor, coordinator and admin screens cannot disagree about who sees what or how the totals
// are added up. The route and the page are still to come; this is the server-side half.
const Delivery = require("../models/Delivery");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const { outcomeOf, roundAmount } = require("./foodOutcome");
const { isValidDateString, addDays } = require("./availability");
const mongoose = require("mongoose");

// The kinds a user can filter the history by.
const HISTORY_KINDS = Object.freeze(["donated", "accepted", "distributed", "wasted"]);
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

// #99 Checks the history query string: search, dates, kind and pages.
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

// Who may see which records: an admin sees everything, a coordinator sees what their organization
// received, and a donor (or a host who posted leftovers) sees their own food. Anyone else gets null.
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

  if (params.from || params.to) {
    if (params.from) filter.deliveredAt.$gte = new Date(`${params.from}T00:00:00+06:00`);
    if (params.to) {
      // The end day is inclusive: everything before the next Dhaka day.
      filter.deliveredAt.$lt = new Date(`${addDays(params.to, 1)}T00:00:00+06:00`);
    }
  }

  // "donated" is every delivered record; the other kinds need that part to be above zero.
  if (params.kind && params.kind !== "donated") {
    const part = params.kind === "wasted" ? "disposed" : params.kind;
    filter[`quantities.${part}`] = { $gt: 0 };
  }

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

// #99 One page of the authorized history, newest delivery first, with totals per unit.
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
