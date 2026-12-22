// Food outcomes: what happened to food after it was delivered.
// Every action here follows the same steps:
//   1. find the outcome the user may see   2. check who they are   3. read the form
//   4. save it                              5. tell the donor       6. send back the new outcome
// The balance rule and the saving live in utils/foodOutcome.js.
const mongoose = require("mongoose");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const User = require("../models/User");
const { ApiError } = require("../utils/apiResponse");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const { amountText } = require("../utils/units");
const foodOutcome = require("../utils/foodOutcome");
const outcomeNotify = require("../utils/outcomeNotify");
const { mayRequest } = require("../utils/outcomeRequests");

const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);

// ---------- Who may do what ----------

// Who may see an outcome: an admin, the coordinator who received the food, and the donor.
// Collectors can't: their job ends at delivery.
async function canSeeOutcome(user, pickup, delivery) {
  if (user.role === "admin") return true;
  if (user.role === "coordinator") return user.status === "active" && sameId(pickup.coordinator, user._id);
  if (FOOD_POSTER_ROLES.includes(user.role)) {
    const donor = delivery && delivery.donor ? delivery.donor : (await foodOutcome.foodSourceOf(pickup)).donor;
    return sameId(donor, user._id);
  }
  return false;
}

// The active coordinator who received this food, when their organisation is of this type.
const isReceiving = (user, delivery, coordinatorType) => user.role === "coordinator" && user.status === "active"
  && sameId(delivery.coordinator, user._id) && delivery.coordinatorType === coordinatorType;

const isReceivingOrphanage = (user, delivery) => isReceiving(user, delivery, "orphanage");
const isReceivingOutreach = (user, delivery) => isReceiving(user, delivery, "outreach");
// Either kind records shortages and disposals.
const isReceivingCoordinator = (user, delivery) =>
  isReceivingOrphanage(user, delivery) || isReceivingOutreach(user, delivery);

// An older `receipt` (recorded by an admin) counts as a confirmation too.
const alreadyConfirmed = (delivery) => Boolean(delivery.confirmation || delivery.receipt);
const remainingOf = (delivery) => foodOutcome.remainingOf(delivery.deliveredQuantity, delivery.quantities);

// An orphanage must confirm what arrived before anything else is recorded, because confirming sets
// the parts. Street outreach never confirms.
const needsConfirmationFirst = (delivery) =>
  delivery.coordinatorType === "orphanage" && !alreadyConfirmed(delivery);

// The buttons this user may see. The screen shows only what the server allows.
function actionsFor(user, delivery) {
  const hasLeft = remainingOf(delivery) > 0;
  const confirmed = !needsConfirmationFirst(delivery);
  const canRecordLost = isReceivingCoordinator(user, delivery) && confirmed && hasLeft;
  return {
    confirm: isReceivingOrphanage(user, delivery) && !alreadyConfirmed(delivery),
    distribute: isReceivingOutreach(user, delivery) && hasLeft,
    dispose: canRecordLost,
    shortage: canRecordLost,
    requestCorrection: mayRequest(user, delivery, "correction") && confirmed,
    requestDestination: mayRequest(user, delivery, "destination_change") && confirmed && hasLeft
  };
}

// ---------- Shared steps ----------

// Step 1: the delivered pickup's outcome, if this user may see it.
// Someone else's pickup answers 404, like a missing one, so it doesn't reveal that it exists.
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

// Other active coordinators the food could be moved to (names only).
function destinationsFor(delivery) {
  const current = delivery.coordinator && delivery.coordinator._id ? delivery.coordinator._id : delivery.coordinator;
  return User.find({ role: "coordinator", status: "active", _id: { $ne: current } })
    .select("name")
    .sort({ name: 1 })
    .lean();
}

// The outcome as the screen needs it: numbers, entries, and which buttons to show.
async function outcomeFor(user, delivery) {
  const view = await foodOutcome.outcomeView(delivery);
  const actions = actionsFor(user, delivery);
  return {
    ...view,
    actions,
    destinations: actions.requestDestination ? await destinationsFor(delivery) : []
  };
}

// Step 4: turns a save that didn't go through into an error.
function checkSaved(saved, unit) {
  if (saved.busy) throw new ApiError(409, "TRY_AGAIN", "Someone changed this food's outcome at the same moment. Try again.");
  if (!saved.delivery) {
    throw new ApiError(409, "NOT_ENOUGH_LEFT", `Only ${amountText(saved.remaining, unit)} is left to record.`);
  }
}

// Step 6: sends back the new outcome, with a message.
async function sendOutcome(res, user, delivery, message, status = 201) {
  res.status(status).json({
    success: true,
    message: delivery.donor ? `${message} We've let the donor know.` : message,
    data: await outcomeFor(user, delivery)
  });
}

const nothingLeftError = () => new ApiError(409, "NOTHING_LEFT", "All of this food is already recorded.");
const alreadyConfirmedError = () =>
  new ApiError(409, "ALREADY_CONFIRMED", "What arrived was already confirmed for this food.");

// ---------- The actions ----------

// GET /api/pickups/:id/outcome
async function getPickupOutcome(req, res) {
  const delivery = await findVisibleOutcome(req);
  res.json({ success: true, data: await outcomeFor(req.user, delivery) });
}

// POST /api/pickups/:id/outcome/confirm
//   body: { received, accepted, rejectedUnsafe, safetyReason, disputed, disputeReason, disputeDetails, note }
// The orphanage confirms what arrived, once. Food rejected as unsafe is only recorded: it is never
// offered to anyone else.
async function confirmArrival(req, res) {
  const delivery = await findVisibleOutcome(req);
  if (!isReceivingOrphanage(req.user, delivery)) {
    throw new ApiError(403, "NOT_ALLOWED", "Only the orphanage that received this food can confirm what arrived.");
  }
  if (alreadyConfirmed(delivery)) throw alreadyConfirmedError();

  const { error, arrival } = foodOutcome.readArrival(req.body, { delivered: delivery.deliveredQuantity, unit: delivery.unit });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const updated = await foodOutcome.confirmArrival(delivery, arrival, req.user);
  if (!updated) {
    // Confirmed a moment ago, or something was recorded first (only in older records).
    const latest = await Delivery.findById(delivery._id);
    if (!latest || alreadyConfirmed(latest)) throw alreadyConfirmedError();
    throw new ApiError(409, "OUTCOME_CHANGED", "Something was already recorded for this food, so what arrived can't be confirmed as a whole. Ask an admin to correct it.");
  }
  await outcomeNotify.notifyArrivalConfirmed(updated, req.user);
  await sendOutcome(res, req.user, updated, "What arrived is confirmed.", 200);
}

// POST /api/pickups/:id/outcome/distributions
//   body: { quantity, peopleServed, area, distributedOn }
// The street group records what it handed out: totals only, never who was served.
async function recordDistribution(req, res) {
  const delivery = await findVisibleOutcome(req);
  if (!isReceivingOutreach(req.user, delivery)) {
    throw new ApiError(403, "NOT_ALLOWED", "Only the outreach group that received this food can record what it handed out.");
  }
  if (remainingOf(delivery) === 0) throw nothingLeftError();

  const { error, distribution } = foodOutcome.readDistribution(req.body, { unit: delivery.unit, deliveredAt: delivery.deliveredAt });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const saved = await foodOutcome.recordDistribution(delivery, distribution, req.user);
  checkSaved(saved, delivery.unit);
  await outcomeNotify.notifyDistribution(saved.delivery, distribution, req.user);
  await sendOutcome(res, req.user, saved.delivery, "Distribution saved.");
}

// Steps 1-2 for lost food. `what` is "a disposal" or "a shortage".
async function findLostFoodOutcome(req, what) {
  const delivery = await findVisibleOutcome(req);
  if (!isReceivingCoordinator(req.user, delivery)) {
    throw new ApiError(403, "NOT_ALLOWED", `Only the coordinator who received this food can record ${what}.`);
  }
  if (needsConfirmationFirst(delivery)) {
    throw new ApiError(409, "CONFIRM_FIRST", `Confirm what arrived before recording ${what}.`);
  }
  if (remainingOf(delivery) === 0) throw nothingLeftError();
  return delivery;
}

// POST /api/pickups/:id/outcome/disposals
//   body: { quantity, reason, note }
// Food thrown away from what is still remaining.
async function recordDisposal(req, res) {
  const delivery = await findLostFoodOutcome(req, "a disposal");

  const { error, disposal } = foodOutcome.readDisposal(req.body, { unit: delivery.unit });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const saved = await foodOutcome.recordDisposal(delivery, disposal, req.user);
  checkSaved(saved, delivery.unit);
  await outcomeNotify.notifyDisposal(saved.delivery, disposal, req.user);
  await sendOutcome(res, req.user, saved.delivery, "Disposal saved.");
}

// POST /api/pickups/:id/outcome/shortages
//   body: { quantity, reason, note }
// Food found missing after delivery.
async function recordShortage(req, res) {
  const delivery = await findLostFoodOutcome(req, "a shortage");

  const { error, shortage } = foodOutcome.readShortage(req.body, { unit: delivery.unit });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const saved = await foodOutcome.recordShortage(delivery, shortage, req.user);
  checkSaved(saved, delivery.unit);
  await outcomeNotify.notifyShortage(saved.delivery, shortage, req.user);
  await sendOutcome(res, req.user, saved.delivery, "Shortage saved.");
}

module.exports = {
  getPickupOutcome,
  confirmArrival,
  recordDistribution,
  recordDisposal,
  recordShortage,
  // Also used by the change-request controller.
  findVisibleOutcome,
  isReceivingCoordinator,
  needsConfirmationFirst,
  remainingOf
};
