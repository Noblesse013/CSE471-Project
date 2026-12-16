// Food outcomes (#99): what happened to food after it was delivered. This is the ONE place for the
// rule that keeps the amounts balanced, so pickup pages, the history and the event reports (#100)
// all agree:
//
//   delivered = shortage + accepted + distributed + rejectedUnsafe + disputed + disposed
//             + redirected + remaining
//
// Every part is in the delivery's unit and is never below 0. "remaining" is never stored: it is
// what is left after the parts, so it can never disagree with them.
//
//   const foodOutcome = require("../utils/foodOutcome");
//   await foodOutcome.recordDeliveredOutcome(pickup);   // when a pickup becomes delivered
//   const numbers = foodOutcome.outcomeOf(delivery);    // { delivered, parts, remaining, status, ... }
const Delivery = require("../models/Delivery");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const User = require("../models/User");

const { OUTCOME_PARTS } = Delivery;

// Amounts are rounded to 6 decimal places, so 0.1 kg + 0.2 kg counts as exactly 0.3 kg.
const roundAmount = (value) => Math.round(value * 1e6) / 1e6;

// Every part as a number. A part that was never set (an older record, or a lean() read) counts as 0.
function partsOf(quantities) {
  const source = quantities && typeof quantities.toObject === "function" ? quantities.toObject() : quantities || {};
  return Object.fromEntries(OUTCOME_PARTS.map((part) => [part, Number(source[part]) || 0]));
}

// What is left after the parts. Never below 0.
function remainingOf(delivered, quantities) {
  const parts = partsOf(quantities);
  const used = OUTCOME_PARTS.reduce((sum, part) => sum + parts[part], 0);
  return Math.max(0, roundAmount((Number(delivered) || 0) - used));
}

// Why these amounts break the rule, or null when they keep it. `quantities` is a plain object of
// proposed parts, e.g. { accepted: 15, disputed: 3 }. Later rounds check every change with this.
function balanceProblem(delivered, quantities = {}) {
  if (typeof delivered !== "number" || !Number.isFinite(delivered) || delivered <= 0) {
    return "The delivered amount must be a number greater than 0.";
  }
  for (const [part, value] of Object.entries(quantities)) {
    if (!OUTCOME_PARTS.includes(part)) return `"${part}" is not a part of a food outcome.`;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      return `${part} must be a number of 0 or more.`;
    }
  }
  const used = roundAmount(OUTCOME_PARTS.reduce((sum, part) => sum + (quantities[part] || 0), 0));
  if (used > roundAmount(delivered)) {
    return `The parts add up to ${used}, which is more than the ${roundAmount(delivered)} delivered.`;
  }
  return null;
}

// Orphanage acceptance and street distribution are kept apart everywhere (#99, #100).
function categoryOf(coordinatorType) {
  if (coordinatorType === "orphanage") return "orphanage";
  if (coordinatorType === "outreach") return "street";
  return "unclassified";
}

// The numbers for one delivery, for pickup pages, the history and the event reports (#100).
// Works on a document or a plain (lean) object.
//   status: "not_delivered" (no outcome yet), "awaiting" (nothing recorded after delivery),
//           "in_progress" (some recorded), "complete" (every bit of the food is accounted for)
function outcomeOf(delivery) {
  const delivered = delivery.deliveredQuantity;
  const recorded = Boolean(delivery.deliveredAt) && typeof delivered === "number";
  const parts = partsOf(delivery.quantities);
  const remaining = recorded ? remainingOf(delivered, parts) : null;
  let status = "not_delivered";
  if (recorded) {
    if (remaining === 0) status = "complete";
    else if (OUTCOME_PARTS.some((part) => parts[part] > 0)) status = "in_progress";
    else status = "awaiting";
  }
  return {
    recorded,
    status,
    category: categoryOf(delivery.coordinatorType),
    foodName: delivery.foodName || null,
    unit: delivery.unit || null,
    delivered: recorded ? delivered : null,
    deliveredAt: delivery.deliveredAt || null,
    parts,
    remaining
  };
}

// A delivery record follows the pickup from the first assignment (#83). Reassigning must not
// create a second one; the unique index on Delivery.pickup is the final guard against a race.
async function ensureDelivery(pickupId) {
  const existing = await Delivery.findOne({ pickup: pickupId });
  if (existing) return existing;
  try {
    return await Delivery.create({ pickup: pickupId });
  } catch (error) {
    if (error.code === 11000) return Delivery.findOne({ pickup: pickupId });
    throw error;
  }
}

const idOf = (value) => (value && value._id ? value._id : value) || null;

// Where a pickup's food came from: its reservation's food post, and the donor (or host) who posted
// it. Old Assignment 03 pickups have no reservation, so they have no donor.
async function foodSourceOf(pickup) {
  const reservationId = idOf(pickup.reservation);
  if (!reservationId) return { donor: null, listing: null };
  const reservation = await Reservation.findById(reservationId).select("listing").lean();
  if (!reservation) return { donor: null, listing: null };
  const listing = await FoodListing.findById(reservation.listing).select("donor").lean();
  return { donor: listing ? listing.donor : null, listing: reservation.listing };
}

// Starts the outcome when a pickup is delivered: copies who and what from the pickup onto its
// delivery record, and logs who delivered it and when. Only the first call fills it, so calling it
// again (a retry, or the first read of a pickup delivered before #99) changes nothing.
async function recordDeliveredOutcome(pickup) {
  if (!pickup || pickup.status !== "delivered") return null;
  const delivery = await ensureDelivery(pickup._id);
  if (delivery.deliveredAt) return delivery;

  const coordinatorId = idOf(pickup.coordinator);
  const [coordinator, source] = await Promise.all([
    coordinatorId ? User.findById(coordinatorId).select("coordinatorType").lean() : null,
    foodSourceOf(pickup)
  ]);
  // The status change that delivered it: who pressed the button, and when.
  const deliveredEvent = [...(pickup.activity || [])].reverse()
    .find((event) => event.type === "status_changed" && event.toStatus === "delivered");
  const deliveredAt = pickup.deliveredAt || (deliveredEvent && deliveredEvent.at) || new Date();

  // Conditional: if another request filled it a moment ago, this one changes nothing.
  const updated = await Delivery.findOneAndUpdate(
    { _id: delivery._id, deliveredAt: null },
    {
      $set: {
        coordinator: coordinatorId,
        coordinatorType: (coordinator && coordinator.coordinatorType) || null,
        donor: source.donor,
        listing: source.listing,
        foodName: pickup.foodName,
        deliveredQuantity: pickup.quantity,
        unit: pickup.unit,
        deliveredAt
      },
      $push: {
        outcomeLog: {
          type: "delivered",
          actor: deliveredEvent ? idOf(deliveredEvent.actor) : null,
          quantity: pickup.quantity,
          at: deliveredAt
        }
      }
    },
    { new: true }
  );
  return updated || Delivery.findById(delivery._id);
}

const person = (user) => (user && user.name !== undefined ? { _id: user._id, name: user.name } : null);

// The API view of one outcome: the numbers, the names a screen shows, and the outcome's own log.
// Only names are shared, never emails or phone numbers.
async function outcomeView(delivery) {
  await delivery.populate([
    { path: "coordinator", select: "name" },
    { path: "donor", select: "name" },
    { path: "outcomeLog.actor", select: "name role" }
  ]);
  return {
    _id: delivery._id,
    pickup: idOf(delivery.pickup),
    ...outcomeOf(delivery),
    coordinator: person(delivery.coordinator),
    donor: person(delivery.donor),
    log: (delivery.outcomeLog || []).map((event) => ({
      type: event.type,
      quantity: event.quantity,
      note: event.note || null,
      at: event.at,
      actor: event.actor && event.actor.name !== undefined ? { name: event.actor.name, role: event.actor.role } : null
    }))
  };
}

module.exports = {
  OUTCOME_PARTS,
  roundAmount,
  partsOf,
  remainingOf,
  balanceProblem,
  categoryOf,
  outcomeOf,
  ensureDelivery,
  foodSourceOf,
  recordDeliveredOutcome,
  outcomeView
};
