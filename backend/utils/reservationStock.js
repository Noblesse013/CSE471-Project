// #28/#85 The single place that moves reserved food between a food post, a food request and a
// reservation. Every change is ONE conditional database update, so two requests at the same moment
// can never reserve more food than exists or return the same food twice.
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");

const round = (expression) => ({ $round: [expression, 6] });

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

// Gives a cancelled reservation's food back exactly once. Callers must first flip the reservation
// from "active" to "cancelled" with a conditional update; only that one call reaches this function.
// `onlyIfWindowOpen` is used when a pickup is cancelled (#85): food past its pickup window can't be
// reserved again, so it is not put back on the post. The request is always released either way.
async function releaseReservationStock(reservation, { now = new Date(), onlyIfWindowOpen = false } = {}) {
  const listing = await FoodListing.findById(reservation.listing);
  const windowOpen = Boolean(listing) && listing.pickupEnd > now;
  const [returnedListing, releasedRequest] = await Promise.all([
    !onlyIfWindowOpen || windowOpen ? returnToListing(reservation.listing, reservation.quantity) : Promise.resolve(null),
    releaseOnRequest(reservation.request, reservation.requestQuantity)
  ]);
  return {
    // The updated post, or the post as it was when the window had already closed (so the caller
    // can still tell its donor what happened).
    listing: returnedListing || listing,
    request: releasedRequest,
    foodReturned: Boolean(returnedListing)
  };
}

module.exports = {
  holdOnRequest,
  releaseOnRequest,
  takeFromListing,
  returnToListing,
  releaseReservationStock
};
