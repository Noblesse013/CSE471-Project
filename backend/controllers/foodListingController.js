// #24 Post surplus food: create, list mine, view one, edit, cancel, delete.
const mongoose = require("mongoose");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const Event = require("../models/Event");
const { pickupSummary } = require("./pickupController");
const { ApiError } = require("../utils/apiResponse");
const { CONTINUOUS_UNITS, UNITS } = require("../utils/units");
const { normalizeDietaryTags } = require("../utils/dietaryTags");
const { readLocation } = require("../utils/location");
const { alertMatchingCoordinators } = require("../utils/matchAlerts");
const {
  fail,
  requireObjectBody,
  rejectUnknownFields,
  readString,
  readNumber,
  readDate,
  readEnum,
  readBoolean,
  readQueryEnum
} = require("../utils/eventHelpers");

const { ACTIVE_STATUSES, SHOWN_STATUSES, MAX_PICKUP_WINDOW_HOURS, shownStatus, nothingReserved } = FoodListing;
// A pickup in one of these is still on its way, so the post it came from must stay in the list.
const PICKUP_UNDER_WAY = ["pending", ...Pickup.ACTIVE_STATUSES];

// #24 Whether the donor may delete a post. Nobody ever reserved it: yes, it is deleted for real.
// Someone reserved it: only once its pickup window has ended and no pickup of it is under way.
// Then it is hidden from the donor's list (hiddenAt) and the record stays for everyone holding it.
function deleteRule(listing, { everReserved, pickupUnderWay }, now) {
  if (nothingReserved(listing) && !everReserved) return "delete";
  if (listing.pickupEnd <= now && !pickupUnderWay) return "hide";
  return null;
}

const CREATE_FIELDS = [
  "title", "description", "quantity", "unit", "dietaryTags", "pickupLocation", "pickupStart", "pickupEnd",
  "eventId", "clientRequestId", "confirmDuplicate"
];
const EDIT_FIELDS = ["title", "description", "quantity", "unit", "dietaryTags", "pickupLocation", "pickupStart", "pickupEnd"];
const EDIT_HINTS = { eventId: "eventId can't be changed after posting." };
const HOUR = 60 * 60 * 1000;
const MAX_QUANTITY = 10000;

// ---------- reading the request ----------

function readDietaryTags(body) {
  if (body.dietaryTags === undefined) return undefined;
  if (!Array.isArray(body.dietaryTags)) fail("dietaryTags must be a list, e.g. [\"halal\"].");
  const { tags, unknown } = normalizeDietaryTags(body.dietaryTags);
  if (unknown.length) fail(`Unknown dietary tag(s): ${unknown.map(String).join(", ")}.`);
  return tags;
}

// Reads the fields that were sent. On create every required field must be there.
function readFields(body, { creating }) {
  const fields = {
    title: readString(body, "title", { required: creating, min: 2, max: 100 }),
    description: body.description === "" ? "" : readString(body, "description", { max: 500 }),
    quantity: readNumber(body, "quantity", { required: creating, positive: true, max: MAX_QUANTITY }),
    unit: readEnum(body, "unit", UNITS, { required: creating }),
    dietaryTags: readDietaryTags(body),
    pickupLocation: readLocation(body, "pickupLocation", { required: creating }),
    pickupStart: readDate(body, "pickupStart", { required: creating }),
    pickupEnd: readDate(body, "pickupEnd", { required: creating })
  };
  for (const key of Object.keys(fields)) if (fields[key] === undefined) delete fields[key];
  return fields;
}

// Checks that only make sense on the whole post (old values + new ones together).
function checkWholePost({ quantity, unit, pickupStart, pickupEnd }, now) {
  if (!CONTINUOUS_UNITS.includes(unit) && !Number.isInteger(quantity)) {
    fail(`quantity must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.`);
  }
  if (pickupEnd <= pickupStart) fail("pickupEnd must be after pickupStart.");
  if (pickupEnd <= now) fail("pickupEnd must be in the future.");
  if (pickupEnd - pickupStart > MAX_PICKUP_WINDOW_HOURS * HOUR) {
    fail(`The pickup window can be at most ${MAX_PICKUP_WINDOW_HOURS} hours, so the food is still fresh.`);
  }
}

// The event the food is left over from. It must be the user's own event and already completed,
// so a host can only share food that really was left over (#23).
async function readEventId(body, user) {
  const value = body.eventId;
  if (value === undefined || value === null || value === "") {
    if (user.role === "host") {
      throw new ApiError(403, "EVENT_REQUIRED", "Hosts can only share food from one of their completed events.");
    }
    return null;
  }
  if (typeof value !== "string" || !mongoose.isValidObjectId(value)) fail("eventId is not a valid id.");
  const event = await Event.findById(value);
  if (!event) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  if (String(event.owner) !== String(user._id)) {
    throw new ApiError(403, "NOT_YOUR_EVENT", "You can only share food from your own event.");
  }
  if (event.status !== "completed") {
    throw new ApiError(409, "EVENT_NOT_COMPLETED", "You can share leftover food once the event is completed.");
  }
  return value;
}

// #25 The same food is compared by name, ignoring case and surrounding spaces.
function normalizeTitle(title) {
  return title.trim().toLowerCase();
}

// #25 A duplicate is the same donor's still-open post with the same food, amount and unit,
// and a pickup window that overlaps this one. Touching windows (6-7 and 7-8) don't overlap.
function findDuplicateListing({ donor, title, quantity, unit, pickupStart, pickupEnd }, now) {
  return FoodListing.findOne({
    donor,
    status: { $in: ACTIVE_STATUSES },
    quantity,
    unit,
    $and: [
      { pickupEnd: { $gt: now } }, // the old post is still open
      { pickupStart: { $lt: pickupEnd } }, // old start before the new end
      { pickupEnd: { $gt: pickupStart } } // old end after the new start
    ],
    $expr: { $eq: [{ $toLower: { $trim: { input: "$title" } } }, normalizeTitle(title)] }
  });
}

// ---------- sending it back ----------

function toPublic(listing, now = new Date()) {
  return {
    _id: listing._id,
    donor: listing.donor,
    eventId: listing.eventId,
    title: listing.title,
    description: listing.description,
    quantity: listing.quantity,
    remainingQuantity: listing.remainingQuantity,
    reservedQuantity: Math.round((listing.quantity - listing.remainingQuantity) * 1e6) / 1e6,
    unit: listing.unit,
    dietaryTags: listing.dietaryTags,
    pickupLocation: listing.pickupLocation,
    pickupStart: listing.pickupStart,
    pickupEnd: listing.pickupEnd,
    status: shownStatus(listing, now),
    cancelledAt: listing.cancelledAt,
    cancelReason: listing.cancelReason,
    createdAt: listing.createdAt,
    updatedAt: listing.updatedAt
  };
}

async function findListing(id) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const listing = await FoodListing.findById(id);
  if (!listing) throw new ApiError(404, "LISTING_NOT_FOUND", "Food post not found.");
  return listing;
}

// Edit and cancel are only for the donor, and only while nothing is reserved.
function checkCanChange(listing, user, now, action) {
  if (String(listing.donor) !== String(user._id)) {
    throw new ApiError(403, "NOT_YOUR_LISTING", `Only the donor who posted this food can ${action} it.`);
  }
  const status = shownStatus(listing, now);
  if (status === "cancelled") throw new ApiError(409, "LISTING_CANCELLED", "This food post is already cancelled.");
  if (status === "expired") throw new ApiError(409, "LISTING_EXPIRED", "The pickup window has ended, so this post is closed.");
  if (!nothingReserved(listing)) {
    throw new ApiError(409, "LISTING_RESERVED", `Some of this food is already reserved, so it can't be ${action === "edit" ? "edited" : "cancelled"}.`);
  }
}

// Saves only if, at that exact moment, the post is still unchanged and nothing is reserved.
// A reservation (#28) arriving at the same time can't be lost: one of the two wins cleanly.
async function updateIfUnreserved(listing, update, now) {
  const saved = await FoodListing.findOneAndUpdate(
    {
      _id: listing._id,
      __v: listing.__v,
      status: { $in: ACTIVE_STATUSES },
      pickupEnd: { $gt: now },
      quantity: listing.quantity,
      remainingQuantity: listing.quantity
    },
    { ...update, $inc: { __v: 1 } },
    { new: true, runValidators: true }
  );
  if (!saved) {
    throw new ApiError(409, "LISTING_CHANGED", "This food post changed or was reserved a moment ago. Reload it and try again.");
  }
  return saved;
}

// ---------- the routes ----------

// POST /api/food-listings
async function createListing(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, CREATE_FIELDS);
  const now = new Date();
  const fields = readFields(body, { creating: true });
  checkWholePost(fields, now);
  const eventId = await readEventId(body, req.user);
  const clientRequestId = readString(body, "clientRequestId", { max: 100 });
  const confirmDuplicate = readBoolean(body, "confirmDuplicate");

  // #25 Double-click protection: the same form submission is always the same post.
  if (clientRequestId) {
    const existing = await FoodListing.findOne({ donor: req.user._id, clientRequestId });
    if (existing) return res.status(201).json({ success: true, data: toPublic(existing, now) });
  }

  if (!confirmDuplicate) {
    const duplicate = await findDuplicateListing({ donor: req.user._id, ...fields }, now);
    if (duplicate) {
      // The same request id means this is the first post coming back, not a new duplicate.
      if (clientRequestId && duplicate.clientRequestId === clientRequestId) {
        return res.status(201).json({ success: true, data: toPublic(duplicate, now) });
      }
      return res.status(409).json({
        success: false,
        error: {
          code: "DUPLICATE_LISTING",
          message: `Looks like a duplicate of your post "${duplicate.title}".`,
          duplicate: toPublic(duplicate, now)
        }
      });
    }
  }

  try {
    const listing = await FoodListing.create({
      ...fields,
      dietaryTags: fields.dietaryTags || [],
      eventId,
      donor: req.user._id,
      remainingQuantity: fields.quantity,
      clientRequestId: clientRequestId || null
    });
    // #87 Tell coordinators whose waiting requests this food matches. A failed alert never
    // stops the post from being saved.
    try {
      await alertMatchingCoordinators(listing, { donorName: req.user.name || "A donor", now });
    } catch (error) {
      console.error("Couldn't send match alerts:", error.message);
    }
    res.status(201).json({ success: true, data: toPublic(listing, now) });
  } catch (error) {
    // Two requests with the same id raced past the check above. The unique index lets only
    // one create; the other returns the post that won.
    if (error.code === 11000 && clientRequestId) {
      const existing = await FoodListing.findOne({ donor: req.user._id, clientRequestId });
      if (existing) return res.status(201).json({ success: true, data: toPublic(existing, now) });
    }
    throw error;
  }
}

// GET /api/food-listings/mine?status=open
async function listMyListings(req, res) {
  const status = readQueryEnum(req.query, "status", SHOWN_STATUSES);
  const now = new Date();
  // Posts the donor deleted after a reservation (hiddenAt) are left out.
  const listings = await FoodListing.find({ donor: req.user._id, hiddenAt: null }).sort({ createdAt: -1, _id: -1 });
  // Who is holding food from each post (active or picked up), with their name and email, so the
  // donor knows who is coming and can get in touch. Cancelled reservations aren't listed, but they
  // still count as "reserved once" when deciding whether a post can be deleted (see deleteRule).
  const reservations = await Reservation.find({ listing: { $in: listings.map((l) => l._id) } })
    .sort({ createdAt: 1, _id: 1 })
    .populate("coordinator", "name email coordinatorType")
    .lean();
  const pickups = await Pickup.find({ reservation: { $in: reservations.map((r) => r._id) } })
    .sort({ createdAt: -1, _id: -1 })
    .populate("collector", "name")
    .populate("activity.actor", "name role")
    .populate("activity.collector", "name")
    .populate("activity.previousCollector", "name")
    .lean();
  const pickupByReservation = new Map();
  for (const pickup of pickups) {
    const key = String(pickup.reservation);
    if (!pickupByReservation.has(key)) pickupByReservation.set(key, pickupSummary(pickup));
  }
  const everReserved = new Set(reservations.map((r) => String(r.listing)));
  const listingOfReservation = new Map(reservations.map((r) => [String(r._id), String(r.listing)]));
  const underWay = new Set(pickups
    .filter((pickup) => PICKUP_UNDER_WAY.includes(pickup.status))
    .map((pickup) => listingOfReservation.get(String(pickup.reservation))));
  const byListing = new Map();
  for (const r of reservations) {
    if (r.status === "cancelled") continue;
    const list = byListing.get(String(r.listing)) || [];
    list.push({
      _id: r._id,
      quantity: r.quantity,
      unit: r.unit,
      status: r.status,
      createdAt: r.createdAt,
      pickup: pickupByReservation.get(String(r._id)) || null,
      coordinator: r.coordinator
        ? { name: r.coordinator.name, email: r.coordinator.email, coordinatorType: r.coordinator.coordinatorType }
        : null
    });
    byListing.set(String(r.listing), list);
  }
  const data = listings
    .map((l) => ({
      ...toPublic(l, now),
      reservations: byListing.get(String(l._id)) || [],
      canDelete: Boolean(deleteRule(l, { everReserved: everReserved.has(String(l._id)), pickupUnderWay: underWay.has(String(l._id)) }, now))
    }))
    .filter((l) => !status || l.status === status);
  res.json({ success: true, count: data.length, data });
}

// GET /api/food-listings/:id
async function getListing(req, res) {
  const listing = await findListing(req.params.id);
  res.json({ success: true, data: toPublic(listing) });
}

// PATCH /api/food-listings/:id
async function updateListing(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, EDIT_FIELDS, EDIT_HINTS);
  const now = new Date();
  const listing = await findListing(req.params.id);
  checkCanChange(listing, req.user, now, "edit");

  const fields = readFields(body, { creating: false });
  if (Object.keys(fields).length === 0) fail(`Send at least one field to change: ${EDIT_FIELDS.join(", ")}.`);
  checkWholePost({
    quantity: fields.quantity ?? listing.quantity,
    unit: fields.unit ?? listing.unit,
    pickupStart: fields.pickupStart ?? listing.pickupStart,
    pickupEnd: fields.pickupEnd ?? listing.pickupEnd
  }, now);

  const set = { ...fields };
  if (fields.quantity !== undefined) set.remainingQuantity = fields.quantity; // nothing is reserved yet
  const saved = await updateIfUnreserved(listing, { $set: set }, now);
  res.json({ success: true, data: toPublic(saved, now) });
}

// POST /api/food-listings/:id/cancel   body: { reason? }
async function cancelListing(req, res) {
  const body = req.body === undefined ? {} : requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason"]);
  const reason = readString(body, "reason", { max: 300 }) || "";
  const now = new Date();
  const listing = await findListing(req.params.id);
  checkCanChange(listing, req.user, now, "cancel");

  const saved = await updateIfUnreserved(listing, { $set: { status: "cancelled", cancelledAt: now, cancelReason: reason } }, now);
  res.json({ success: true, data: toPublic(saved, now) });
}

// DELETE /api/food-listings/:id
// Removes the post for good. Only the donor who posted it, and only if no coordinator ever reserved any
// of it: a reservation (even a cancelled one) is part of a coordinator's history, so a post with one
// can only be cancelled. Open, cancelled and expired posts can all be deleted.
async function deleteListing(req, res) {
  const listing = await findListing(req.params.id);
  if (String(listing.donor) !== String(req.user._id)) {
    throw new ApiError(403, "NOT_YOUR_LISTING", "Only the donor who posted this food can delete it.");
  }
  if (listing.hiddenAt) throw new ApiError(404, "LISTING_NOT_FOUND", "Food post not found.");
  const now = new Date();
  const reservationIds = await Reservation.find({ listing: listing._id }).distinct("_id");
  const pickupUnderWay = reservationIds.length > 0
    && Boolean(await Pickup.exists({ reservation: { $in: reservationIds }, status: { $in: PICKUP_UNDER_WAY } }));
  const rule = deleteRule(listing, { everReserved: reservationIds.length > 0, pickupUnderWay }, now);
  if (!rule) {
    if (pickupUnderWay) {
      throw new ApiError(409, "PICKUP_UNDER_WAY", "A pickup of this food is still on its way, so it can't be deleted yet.");
    }
    throw new ApiError(409, "LISTING_HAS_RESERVATIONS", "A coordinator has reserved some of this food, so it can be deleted once its pickup time has ended. You can cancel it instead.");
  }
  if (rule === "hide") {
    // The record stays for the coordinators, pickups and history that point to it.
    const hidden = await FoodListing.findOneAndUpdate(
      { _id: listing._id, hiddenAt: null },
      { $set: { hiddenAt: now } },
      { new: true }
    );
    if (!hidden) throw new ApiError(404, "LISTING_NOT_FOUND", "Food post not found.");
    return res.json({ success: true, message: "Food post deleted.", data: { _id: listing._id } });
  }
  // Deletes only if, at that exact moment, the post is unchanged and nothing is reserved, so a
  // reservation arriving at the same time can't be left pointing at a deleted post.
  const { deletedCount } = await FoodListing.deleteOne({
    _id: listing._id,
    __v: listing.__v,
    quantity: listing.quantity,
    remainingQuantity: listing.quantity
  });
  if (deletedCount !== 1) {
    throw new ApiError(409, "LISTING_CHANGED", "This food post changed or was reserved a moment ago. Reload it and try again.");
  }
  res.json({ success: true, message: "Food post deleted.", data: { _id: listing._id } });
}

module.exports = { createListing, listMyListings, getListing, updateListing, cancelListing, deleteListing, toPublic };
