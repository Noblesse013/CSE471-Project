// #26 Submit food requests: an approved coordinator creates, lists, views, edits and cancels
// their own requests. The route only lets approved coordinators in (requireFoodRequester, #23).
// #27 Matching: the ranked food posts for one of their requests.
const mongoose = require("mongoose");
const FoodRequest = require("../models/FoodRequest");
const FoodListing = require("../models/FoodListing");
const { toPublic: listingToPublic } = require("./foodListingController");
const { SKIP_REASONS, comparableUnits, maxDistanceKm, rankMatches, stillNeeded } = require("../utils/matching");
const { ApiError } = require("../utils/apiResponse");
const { CONTINUOUS_UNITS, UNITS } = require("../utils/units");
const { normalizeDietaryTags } = require("../utils/dietaryTags");
const { readLocation } = require("../utils/location");
const {
  fail,
  requireObjectBody,
  rejectUnknownFields,
  readString,
  readNumber,
  readDate,
  readEnum,
  readQueryEnum
} = require("../utils/eventHelpers");

const { SHOWN_STATUSES, MAX_DEADLINE_DAYS, shownStatus } = FoodRequest;

const FIELDS = ["quantity", "unit", "dietaryNeeds", "location", "deadline", "peopleToServe", "notes"];
const DAY = 24 * 60 * 60 * 1000;
const MAX_QUANTITY = 10000;
const MAX_PEOPLE = 100000;

// ---------- reading the request ----------

function readDietaryNeeds(body) {
  if (body.dietaryNeeds === undefined) return undefined;
  if (!Array.isArray(body.dietaryNeeds)) fail("dietaryNeeds must be a list, e.g. [\"halal\"].");
  const { tags, unknown } = normalizeDietaryTags(body.dietaryNeeds);
  if (unknown.length) fail(`Unknown dietary need(s): ${unknown.map(String).join(", ")}. Use the shared list from GET /api/dietary-tags.`);
  return tags;
}

// Reads the fields that were sent. On create every required field must be there.
function readFields(body, { creating }) {
  const fields = {
    quantity: readNumber(body, "quantity", { required: creating, positive: true, max: MAX_QUANTITY }),
    unit: readEnum(body, "unit", UNITS, { required: creating }),
    dietaryNeeds: readDietaryNeeds(body),
    location: readLocation(body, "location", { required: creating }),
    deadline: readDate(body, "deadline", { required: creating }),
    // null clears it on edit.
    peopleToServe: body.peopleToServe === null ? null : readNumber(body, "peopleToServe", { integer: true, min: 1, max: MAX_PEOPLE }),
    notes: body.notes === "" ? "" : readString(body, "notes", { max: 500 })
  };
  for (const key of Object.keys(fields)) if (fields[key] === undefined) delete fields[key];
  return fields;
}

// Checks that only make sense on the whole request (old values + new ones together).
function checkWholeRequest({ quantity, unit, deadline }, now) {
  if (!CONTINUOUS_UNITS.includes(unit) && !Number.isInteger(quantity)) {
    fail(`quantity must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.`);
  }
  if (deadline <= now) fail("deadline must be in the future.");
  if (deadline - now > MAX_DEADLINE_DAYS * DAY) fail(`deadline can be at most ${MAX_DEADLINE_DAYS} days from now.`);
}

// ---------- sending it back ----------

function toPublic(request, now = new Date()) {
  return {
    _id: request._id,
    coordinator: request.coordinator,
    quantity: request.quantity,
    reservedQuantity: request.reservedQuantity || 0,
    stillNeeded: stillNeeded(request),
    unit: request.unit,
    dietaryNeeds: request.dietaryNeeds,
    location: request.location,
    deadline: request.deadline,
    peopleToServe: request.peopleToServe,
    notes: request.notes,
    status: shownStatus(request, now),
    cancelledAt: request.cancelledAt,
    cancelReason: request.cancelReason,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt
  };
}

// Coordinators only see their own requests. Someone else's answers 404, exactly like a missing
// one, so other organisations' needs and addresses aren't revealed.
async function findOwnRequest(id, user) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const request = await FoodRequest.findById(id);
  if (!request || String(request.coordinator) !== String(user._id)) {
    throw new ApiError(404, "REQUEST_NOT_FOUND", "Food request not found.");
  }
  return request;
}

// Edit and cancel are only allowed while the request is pending: once food is reserved for it
// (#28), changing the amount could break the reservation.
function checkCanChange(request, now, action) {
  const status = shownStatus(request, now);
  if (status === "pending") return;
  const messages = {
    expired: "The deadline has passed, so this request is closed.",
    cancelled: "This request is already cancelled.",
    matched: `Food is already reserved for this request, so it can't be ${action === "edit" ? "edited" : "cancelled"}. Cancel the reservations first.`,
    fulfilled: "This request is already fulfilled."
  };
  throw new ApiError(409, `REQUEST_${status.toUpperCase()}`, messages[status]);
}

// Saves only if, at that exact moment, the request is unchanged and still pending.
// A reservation (#28) arriving at the same time can't be lost: one of the two wins cleanly.
async function updateIfPending(request, update, now) {
  const saved = await FoodRequest.findOneAndUpdate(
    { _id: request._id, __v: request.__v, status: "pending", deadline: { $gt: now } },
    { ...update, $inc: { __v: 1 } },
    { new: true, runValidators: true }
  );
  if (!saved) {
    throw new ApiError(409, "REQUEST_CHANGED", "This request changed or food was reserved for it a moment ago. Reload it and try again.");
  }
  return saved;
}

// ---------- the routes ----------

// POST /api/food-requests
async function createRequest(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, FIELDS, { coordinator: "The coordinator is always the logged-in user." });
  const now = new Date();
  const fields = readFields(body, { creating: true });
  checkWholeRequest(fields, now);

  const request = await FoodRequest.create({
    ...fields,
    dietaryNeeds: fields.dietaryNeeds || [],
    coordinator: req.user._id
  });
  res.status(201).json({ success: true, data: toPublic(request, now) });
}

// How many matches per request the dashboard lists (the request's page lists them all).
const DASHBOARD_MATCHES = 5;

// GET /api/food-requests/mine?status=pending
async function listMyRequests(req, res) {
  const status = readQueryEnum(req.query, "status", SHOWN_STATUSES);
  const now = new Date();
  const requests = await FoodRequest.find({ coordinator: req.user._id }).sort({ createdAt: -1, _id: -1 });

  // #27 on the dashboard: for each request still waiting for food, how many posts match it now and
  // the best one, so the coordinator sees there is food without opening every request. Same rules
  // and order as GET /:id/matches. Open posts are loaded once for all the requests.
  const needsFood = (r) => FoodRequest.OPEN_STATUSES.includes(shownStatus(r, now)) && stillNeeded(r) > 0;
  // Like /matches, only posts in a unit some waiting request can use are loaded.
  const units = [...new Set(requests.filter(needsFood).flatMap((r) => comparableUnits(r.unit, UNITS)))];
  const listings = units.length > 0
    ? await FoodListing.find({
      status: { $in: FoodListing.ACTIVE_STATUSES },
      remainingQuantity: { $gt: 0 },
      pickupEnd: { $gt: now },
      unit: { $in: units }
    })
    : [];
  const maxKm = maxDistanceKm();
  const suggestionsFor = (r) => {
    if (!needsFood(r)) return null;
    const { matches } = rankMatches(listings, r, { now, maxKm, limit: Infinity });
    const best = matches[0];
    return {
      count: matches.length,
      // The best few, with what the dashboard's "Suggested food for you" panel shows for each.
      top: matches.slice(0, DASHBOARD_MATCHES).map((m) => ({
        listingId: m.listing._id,
        title: m.listing.title,
        score: m.score,
        distanceKm: m.distanceKm,
        availableQuantity: m.availableQuantity,
        coversNeed: m.coversNeed,
        pickupStart: m.listing.pickupStart,
        pickupEnd: m.listing.pickupEnd,
        address: m.listing.pickupLocation && m.listing.pickupLocation.address,
        dietaryTags: m.listing.dietaryTags || [],
        reasons: m.reasons
      })),
      best: best ? {
        listingId: best.listing._id,
        title: best.listing.title,
        score: best.score,
        distanceKm: best.distanceKm,
        coversNeed: best.coversNeed
      } : null
    };
  };

  const data = requests
    .map((r) => ({ ...toPublic(r, now), suggestions: suggestionsFor(r) }))
    .filter((r) => !status || r.status === status);
  res.json({ success: true, count: data.length, data });
}

// GET /api/food-requests/:id
async function getRequest(req, res) {
  const request = await findOwnRequest(req.params.id, req.user);
  res.json({ success: true, data: toPublic(request) });
}

// PATCH /api/food-requests/:id
async function updateRequest(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, FIELDS, { coordinator: "The coordinator can't be changed." });
  const now = new Date();
  const request = await findOwnRequest(req.params.id, req.user);
  checkCanChange(request, now, "edit");

  const fields = readFields(body, { creating: false });
  if (Object.keys(fields).length === 0) fail(`Send at least one field to change: ${FIELDS.join(", ")}.`);
  checkWholeRequest({
    quantity: fields.quantity ?? request.quantity,
    unit: fields.unit ?? request.unit,
    deadline: fields.deadline ?? request.deadline
  }, now);

  const saved = await updateIfPending(request, { $set: fields }, now);
  res.json({ success: true, data: toPublic(saved, now) });
}

// POST /api/food-requests/:id/cancel   body: { reason? }
async function cancelRequest(req, res) {
  const body = req.body === undefined ? {} : requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason"]);
  const reason = readString(body, "reason", { max: 300 }) || "";
  const now = new Date();
  const request = await findOwnRequest(req.params.id, req.user);
  checkCanChange(request, now, "cancel");

  const saved = await updateIfPending(request, { $set: { status: "cancelled", cancelledAt: now, cancelReason: reason } }, now);
  res.json({ success: true, data: toPublic(saved, now) });
}

// GET /api/food-requests/:id/matches  (#27)
// The food posts that suit this request, best first, each with the reasons it matched.
// `skipped` counts the open posts left out by each hard filter, so an empty list can be explained.
async function listMatches(req, res) {
  const now = new Date();
  const request = await findOwnRequest(req.params.id, req.user);
  const status = shownStatus(request, now);
  if (!FoodRequest.OPEN_STATUSES.includes(status)) {
    throw new ApiError(409, "REQUEST_CLOSED", `This request is ${status}, so no food is suggested for it.`);
  }

  // Only posts that are still open can match; the rest of the rules are in utils/matching.js.
  const listings = await FoodListing.find({
    status: { $in: FoodListing.ACTIVE_STATUSES },
    remainingQuantity: { $gt: 0 },
    pickupEnd: { $gt: now },
    unit: { $in: comparableUnits(request.unit, UNITS) }
  });
  const maxKm = maxDistanceKm();
  const { matches, skipped } = rankMatches(listings, request, { now, maxKm });

  res.json({
    success: true,
    count: matches.length,
    maxDistanceKm: maxKm,
    data: matches.map((match) => ({ ...match, listing: listingToPublic(match.listing, now) })),
    skipped: Object.entries(skipped).map(([reason, count]) => ({ reason, count, message: SKIP_REASONS[reason] }))
  });
}

module.exports = { createRequest, listMyRequests, getRequest, updateRequest, cancelRequest, listMatches, toPublic, findOwnRequest };
