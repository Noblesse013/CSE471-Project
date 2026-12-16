// Food outcomes (#99): what happened to food after it was delivered.
// Read one delivered pickup's outcome, and let the orphanage that received it confirm what arrived.
// The rule and the record live in utils/foodOutcome.js.
const mongoose = require("mongoose");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const { ApiError } = require("../utils/apiResponse");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const foodOutcome = require("../utils/foodOutcome");
const outcomeNotify = require("../utils/outcomeNotify");

const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);

// Who may see a pickup's outcome: an admin, the approved coordinator who received the food, and the
// donor (or host) whose food it was. A collector's job ends at delivery, so collectors don't.
async function canSeeOutcome(user, pickup, delivery) {
  if (user.role === "admin") return true;
  if (user.role === "coordinator") return user.status === "active" && sameId(pickup.coordinator, user._id);
  if (FOOD_POSTER_ROLES.includes(user.role)) {
    const donor = delivery && delivery.donor ? delivery.donor : (await foodOutcome.foodSourceOf(pickup)).donor;
    return sameId(donor, user._id);
  }
  return false;
}

// Only the approved orphanage coordinator who received the food confirms what arrived. Street
// outreach groups record what they handed out instead.
function isReceivingOrphanage(user, delivery) {
  return user.role === "coordinator" && user.status === "active"
    && sameId(delivery.coordinator, user._id) && delivery.coordinatorType === "orphanage";
}

// An Assignment 03 receipt counts too: it is the same confirmation, recorded by an admin.
const alreadyConfirmed = (delivery) => Boolean(delivery.confirmation || delivery.receipt);

// What this user can do next, so the screen only offers what the server allows.
const actionsFor = (user, delivery) => ({ confirm: isReceivingOrphanage(user, delivery) && !alreadyConfirmed(delivery) });

async function outcomeFor(user, delivery) {
  return { ...(await foodOutcome.outcomeView(delivery)), actions: actionsFor(user, delivery) };
}

// The delivery record of a delivered pickup this user may see. Someone else's pickup answers 404,
// exactly like a missing one, so its existence isn't revealed. A pickup that isn't delivered yet
// has no outcome (409). A pickup delivered before #99 gets its record filled the first time.
async function findVisibleOutcome(req) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const pickup = await Pickup.findById(req.params.id);
  const existing = pickup ? await Delivery.findOne({ pickup: pickup._id }) : null;
  if (!pickup || !(await canSeeOutcome(req.user, pickup, existing))) {
    throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");
  }
  if (pickup.status !== "delivered") {
    throw new ApiError(409, "NOT_DELIVERED_YET", "This food hasn't been delivered yet, so it has no outcome.");
  }
  return existing && existing.deliveredAt ? existing : foodOutcome.recordDeliveredOutcome(pickup);
}

// GET /api/pickups/:id/outcome
async function getPickupOutcome(req, res) {
  const delivery = await findVisibleOutcome(req);
  res.json({ success: true, data: await outcomeFor(req.user, delivery) });
}

const alreadyConfirmedError = () =>
  new ApiError(409, "ALREADY_CONFIRMED", "What arrived was already confirmed for this food.");

// POST /api/pickups/:id/outcome/confirm
//   body: { received, accepted, rejectedUnsafe, safetyReason, disputed, disputeReason, disputeDetails, note }
// The orphanage that received the food confirms what arrived, once. Partial acceptance is fine:
// whatever arrived but isn't accepted, rejected or disputed stays as remaining. Food rejected as
// unsafe is only recorded here: it never goes back on the food post or to anyone else.
async function confirmArrival(req, res) {
  const delivery = await findVisibleOutcome(req);
  if (!isReceivingOrphanage(req.user, delivery)) {
    throw new ApiError(403, "NOT_ALLOWED", "Only the orphanage that received this food can confirm what arrived.");
  }
  if (alreadyConfirmed(delivery)) throw alreadyConfirmedError();
  const { error, arrival } = foodOutcome.readArrival(req.body, { delivered: delivery.deliveredQuantity, unit: delivery.unit });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const updated = await foodOutcome.confirmArrival(delivery, arrival, req.user);
  if (!updated) throw alreadyConfirmedError();
  await outcomeNotify.notifyArrivalConfirmed(updated, req.user);
  res.json({
    success: true,
    message: updated.donor ? "What arrived is confirmed. We've let the donor know." : "What arrived is confirmed.",
    data: await outcomeFor(req.user, updated)
  });
}

module.exports = { getPickupOutcome, confirmArrival };
