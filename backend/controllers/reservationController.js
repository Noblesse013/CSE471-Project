// #28 Prevent excess reservations: coordinators reserve food from a match (#27) and can cancel.
//
// The rule that matters: the food reserved can NEVER be more than the food that exists, even when
// two coordinators press Reserve at the same moment. So we never "read, check, then save" in
// separate steps. Each change is ONE conditional database update: it only happens if, at that exact
// moment, there is still enough food (or the request still needs that much). If the condition
// fails, nothing changes and the coordinator is told what's left. No transactions are needed,
// so this also works on the in-memory test database.
//
// A reservation touches three documents, in this order:
//   1. the request:  reservedQuantity goes up    (never above what it needs)
//   2. the post:     remainingQuantity goes down (never below 0)
//   3. the reservation is created
// If a later step fails, the earlier ones are given back, so food never silently disappears.
const mongoose = require("mongoose");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const Reservation = require("../models/Reservation");
const Pickup = require("../models/Pickup");
const User = require("../models/User");
const { notify } = require("../utils/notify");
const { ApiError } = require("../utils/apiResponse");
const { CONTINUOUS_UNITS, amountText } = require("../utils/units");
const { SKIP_REASONS, checkMatch, convertQuantity, stillNeeded } = require("../utils/matching");
const { fail, requireObjectBody, rejectUnknownFields, readNumber, readString, readQueryEnum } = require("../utils/eventHelpers");
const { toPublic: listingToPublic } = require("./foodListingController");
const { toPublic: requestToPublic, findOwnRequest } = require("./foodRequestController");
const { pickupSummary } = require("./pickupController");

const MAX_QUANTITY = 10000;
const round = (expression) => ({ $round: [expression, 6] });

function toPublic(reservation) {
  return {
    _id: reservation._id,
    listing: reservation.listing,
    request: reservation.request,
    coordinator: reservation.coordinator,
    quantity: reservation.quantity,
    unit: reservation.unit,
    requestQuantity: reservation.requestQuantity,
    status: reservation.status,
    cancelledAt: reservation.cancelledAt,
    createdAt: reservation.createdAt,
    updatedAt: reservation.updatedAt
  };
}

// ---------- telling the donor, and who to contact ----------

// The name and email someone on the other side of a reservation can contact.
function contactOf(user) {
  return user ? { name: user.name, email: user.email } : null;
}

// Puts a note under the donor's bell. The reservation is already saved, so a failed notification
// is only logged: it must never undo or block the reservation itself.
async function tellDonor(donorId, coordinatorName, message) {
  try {
    await notify(donorId, message(coordinatorName || "A coordinator"));
  } catch (error) {
    console.error("Couldn't notify the donor:", error.message);
  }
}

// ---------- the single-step updates ----------

// 1. Adds `amount` (request's unit) to what's reserved for the request, only if it still needs that much.
function holdOnRequest(request, amount, now) {
  return FoodRequest.findOneAndUpdate(
    {
      _id: request._id,
      coordinator: request.coordinator,
      status: { $in: FoodRequest.OPEN_STATUSES },
      deadline: { $gt: now },
      $expr: { $lte: [{ $add: [{ $ifNull: ["$reservedQuantity", 0] }, amount] }, { $add: ["$quantity", 1e-9] }] }
    },
    [
      { $set: { reservedQuantity: round({ $add: [{ $ifNull: ["$reservedQuantity", 0] }, amount] }), status: "matched" } },
      { $set: { __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] } } }
    ],
    { new: true }
  );
}

// Gives `amount` back to the request. Back to "pending" once nothing is reserved for it.
function releaseOnRequest(requestId, amount) {
  return FoodRequest.findOneAndUpdate(
    { _id: requestId },
    [
      { $set: { reservedQuantity: round({ $max: [{ $subtract: [{ $ifNull: ["$reservedQuantity", 0] }, amount] }, 0] }) } },
      {
        $set: {
          status: { $cond: [{ $and: [{ $eq: ["$status", "matched"] }, { $lte: ["$reservedQuantity", 0] }] }, "pending", "$status"] },
          __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] }
        }
      }
    ],
    { new: true }
  );
}

// 2. Takes `quantity` (post's unit) off the post, only if that much is still there and it's open.
function takeFromListing(listingId, quantity, now) {
  return FoodListing.findOneAndUpdate(
    {
      _id: listingId,
      status: { $in: FoodListing.ACTIVE_STATUSES },
      pickupEnd: { $gt: now },
      remainingQuantity: { $gte: quantity }
    },
    [
      { $set: { remainingQuantity: round({ $max: [{ $subtract: ["$remainingQuantity", quantity] }, 0] }) } },
      {
        $set: {
          status: { $cond: [{ $lte: ["$remainingQuantity", 0] }, "reserved", "partially_reserved"] },
          // The donor's edit (#24) checks __v, so an edit read before this reservation can't overwrite it.
          __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] }
        }
      }
    ],
    { new: true }
  );
}

// Gives `quantity` back to the post (never above its total). Back to "open" once nothing is reserved.
function returnToListing(listingId, quantity) {
  return FoodListing.findOneAndUpdate(
    { _id: listingId },
    [
      { $set: { remainingQuantity: round({ $min: [{ $add: ["$remainingQuantity", quantity] }, "$quantity"] }) } },
      {
        $set: {
          status: {
            $cond: [
              { $in: ["$status", ["reserved", "partially_reserved"]] },
              { $cond: [{ $gte: ["$remainingQuantity", "$quantity"] }, "open", "partially_reserved"] },
              "$status"
            ]
          },
          __v: { $add: [{ $ifNull: ["$__v", 0] }, 1] }
        }
      }
    ],
    { new: true }
  );
}

// ---------- the routes ----------

function readReserveBody(body) {
  requireObjectBody(body);
  rejectUnknownFields(body, ["requestId", "quantity"]);
  const requestId = readString(body, "requestId", { required: true, max: 50 });
  if (!mongoose.isValidObjectId(requestId)) fail("requestId is not a valid id.");
  const quantity = readNumber(body, "quantity", { required: true, positive: true, max: MAX_QUANTITY });
  return { requestId, quantity };
}

// POST /api/food-listings/:id/reserve   body: { requestId, quantity }   (quantity in the post's unit)
async function reserve(req, res) {
  const { requestId, quantity } = readReserveBody(req.body);
  const now = new Date();
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const listing = await FoodListing.findById(req.params.id);
  if (!listing) throw new ApiError(404, "LISTING_NOT_FOUND", "Food post not found.");
  const request = await findOwnRequest(requestId, req.user);

  const requestStatus = FoodRequest.shownStatus(request, now);
  if (!FoodRequest.OPEN_STATUSES.includes(requestStatus)) {
    throw new ApiError(409, "REQUEST_CLOSED", `This request is ${requestStatus}, so food can't be reserved for it.`);
  }
  // The same rules as the suggestions (#27): food that doesn't suit the request can't be reserved for it.
  const match = checkMatch(listing, request, { now });
  if (!match.ok) {
    if (match.reason === "closed") {
      const shown = FoodListing.shownStatus(listing, now);
      if (shown === "expired") throw new ApiError(409, "LISTING_EXPIRED", "The pickup window has ended, so this food can't be reserved.");
      if (shown === "cancelled") throw new ApiError(409, "LISTING_CANCELLED", "The donor cancelled this post.");
      throw new ApiError(409, "NOT_ENOUGH_FOOD", "Sorry, all of this food has been reserved.");
    }
    throw new ApiError(409, "NOT_A_MATCH", `This food can't be reserved for your request: it ${SKIP_REASONS[match.reason]}.`);
  }
  if (!CONTINUOUS_UNITS.includes(listing.unit) && !Number.isInteger(quantity)) {
    fail(`quantity must be a whole number for '${listing.unit}'.`);
  }
  if (quantity > listing.remainingQuantity) {
    throw new ApiError(409, "NOT_ENOUGH_FOOD", `Sorry, only ${listing.remainingQuantity} ${listing.unit} left now.`);
  }
  const amount = convertQuantity(quantity, listing.unit, request.unit);
  const needed = stillNeeded(request);
  if (amount > needed + 1e-9) {
    throw new ApiError(409, "MORE_THAN_NEEDED", `Your request only needs ${needed} ${request.unit} more.`);
  }

  // 1. Hold it on the request.
  const heldRequest = await holdOnRequest(request, amount, now);
  if (!heldRequest) {
    const fresh = await FoodRequest.findById(request._id);
    if (fresh && FoodRequest.OPEN_STATUSES.includes(FoodRequest.shownStatus(fresh, now))) {
      throw new ApiError(409, "MORE_THAN_NEEDED", `Your request only needs ${stillNeeded(fresh)} ${request.unit} more.`);
    }
    throw new ApiError(409, "REQUEST_CHANGED", "This request changed a moment ago. Reload it and try again.");
  }

  // 2. Take it off the post.
  const takenListing = await takeFromListing(listing._id, quantity, now);
  if (!takenListing) {
    await releaseOnRequest(request._id, amount);
    const fresh = await FoodListing.findById(listing._id);
    const left = fresh && FoodListing.ACTIVE_STATUSES.includes(FoodListing.shownStatus(fresh, now)) ? fresh.remainingQuantity : 0;
    throw new ApiError(409, "NOT_ENOUGH_FOOD", left > 0
      ? `Sorry, only ${left} ${listing.unit} left now.`
      : "Sorry, all of this food has just been reserved.");
  }

  // 3. Record the reservation.
  let reservation;
  try {
    reservation = await Reservation.create({
      listing: listing._id,
      request: request._id,
      coordinator: req.user._id,
      quantity,
      unit: listing.unit,
      requestQuantity: amount
    });
  } catch (error) {
    await Promise.all([returnToListing(listing._id, quantity), releaseOnRequest(request._id, amount)]);
    throw error;
  }

  const left = takenListing.remainingQuantity;
  await tellDonor(listing.donor, req.user.name, (who) =>
    `${who} reserved ${amountText(quantity, listing.unit)} of your "${listing.title}". `
    + (left > 0 ? `${amountText(left, listing.unit)} left.` : "All of it is reserved now.")
    + " See who on your dashboard.");

  res.status(201).json({
    success: true,
    data: {
      reservation: toPublic(reservation),
      listing: listingToPublic(takenListing, now),
      request: requestToPublic(heldRequest, now)
    }
  });
}

// POST /api/reservations/:id/cancel
// Gives the food back exactly once: only the call that flips the status from "active" returns it.
async function cancelReservation(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const now = new Date();
  const reservation = await Reservation.findOneAndUpdate(
    { _id: req.params.id, coordinator: req.user._id, status: "active", pickupLocked: { $ne: true } },
    { $set: { status: "cancelled", cancelledAt: now } },
    { new: true }
  );
  if (!reservation) {
    const existing = await Reservation.findById(req.params.id);
    if (!existing || String(existing.coordinator) !== String(req.user._id)) {
      throw new ApiError(404, "RESERVATION_NOT_FOUND", "Reservation not found.");
    }
    if (existing.status === "active" && (
      existing.pickupLocked || await Pickup.exists({ reservation: existing._id, active: true })
    )) {
      throw new ApiError(409, "PICKUP_EXISTS", "Cancel the active pickup before cancelling this reservation.");
    }
    throw new ApiError(409, `RESERVATION_${existing.status.toUpperCase()}`, `This reservation is already ${existing.status}.`);
  }

  const [listing, request] = await Promise.all([
    returnToListing(reservation.listing, reservation.quantity),
    releaseOnRequest(reservation.request, reservation.requestQuantity)
  ]);
  if (listing) {
    await tellDonor(listing.donor, req.user.name, (who) =>
      `${who} cancelled their reservation of ${amountText(reservation.quantity, reservation.unit)} of your "${listing.title}". `
      + "The food is back on your post for others to reserve.");
  }
  res.json({
    success: true,
    data: {
      reservation: toPublic(reservation),
      listing: listing && listingToPublic(listing, now),
      request: request && requestToPublic(request, now)
    }
  });
}

// GET /api/reservations/mine?requestId=...&status=active
// The coordinator's reservations, newest first, each with its food post.
async function listMyReservations(req, res) {
  const filter = { coordinator: req.user._id };
  if (req.query.requestId !== undefined) {
    if (typeof req.query.requestId !== "string" || !mongoose.isValidObjectId(req.query.requestId)) fail("requestId is not a valid id.");
    filter.request = req.query.requestId;
  }
  const status = readQueryEnum(req.query, "status", Reservation.RESERVATION_STATUSES);
  if (status) filter.status = status;

  const now = new Date();
  const reservations = await Reservation.find(filter).sort({ createdAt: -1, _id: -1 }).populate("listing");
  // The donor's name and email, so the coordinator can arrange the pickup.
  const donorIds = [...new Set(reservations.filter((r) => r.listing).map((r) => String(r.listing.donor)))];
  const donors = new Map((await User.find({ _id: { $in: donorIds } }).select("name email").lean())
    .map((u) => [String(u._id), u]));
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
  const data = reservations.map((r) => ({
    ...toPublic(r),
    listing: r.listing ? listingToPublic(r.listing, now) : null,
    donor: r.listing ? contactOf(donors.get(String(r.listing.donor))) : null,
    pickup: pickupByReservation.get(String(r._id)) || null
  }));
  res.json({ success: true, count: data.length, data });
}

module.exports = { reserve, cancelReservation, listMyReservations, toPublic };
