// Food outcomes (#99): what happened to food after it was delivered.
// Read one delivered pickup's outcome, let the orphanage that received it confirm what arrived, and
// let the outreach group that received it record what it handed out in the street.
// The rule and the record live in utils/foodOutcome.js.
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

// The approved coordinator who received the food, when their organisation is of this type.
const isReceiving = (user, delivery, coordinatorType) => user.role === "coordinator" && user.status === "active"
  && sameId(delivery.coordinator, user._id) && delivery.coordinatorType === coordinatorType;

// Only the orphanage that received the food confirms what arrived, and only the street outreach
// group that received it records what it handed out.
const isReceivingOrphanage = (user, delivery) => isReceiving(user, delivery, "orphanage");
const isReceivingOutreach = (user, delivery) => isReceiving(user, delivery, "outreach");
// Either kind of receiving coordinator records shortages and disposal.
const isReceivingCoordinator = (user, delivery) =>
  isReceivingOrphanage(user, delivery) || isReceivingOutreach(user, delivery);

// An Assignment 03 receipt counts too: it is the same confirmation, recorded by an admin.
const alreadyConfirmed = (delivery) => Boolean(delivery.confirmation || delivery.receipt);
const remainingOf = (delivery) => foodOutcome.remainingOf(delivery.deliveredQuantity, delivery.quantities);

// An orphanage confirms first, because confirming sets the parts once. A disposal, a shortage, or a
// correction or destination change approved before that could be overwritten or push the parts past
// the delivered amount. Street outreach never confirms, so it can always record.
const needsConfirmationFirst = (delivery) =>
  delivery.coordinatorType === "orphanage" && !alreadyConfirmed(delivery);

// What this user can do next, so the screen only offers what the server allows.
const actionsFor = (user, delivery) => ({
  confirm: isReceivingOrphanage(user, delivery) && !alreadyConfirmed(delivery),
  distribute: isReceivingOutreach(user, delivery) && remainingOf(delivery) > 0,
  dispose: isReceivingCoordinator(user, delivery) && !needsConfirmationFirst(delivery) && remainingOf(delivery) > 0,
  shortage: isReceivingCoordinator(user, delivery) && !needsConfirmationFirst(delivery) && remainingOf(delivery) > 0,
  requestCorrection: mayRequest(user, delivery, "correction") && !needsConfirmationFirst(delivery),
  requestDestination: mayRequest(user, delivery, "destination_change") && !needsConfirmationFirst(delivery)
    && remainingOf(delivery) > 0
});

// The other approved coordinators a destination change may name, names only. Empty for everyone
// except the coordinator who received the food.
async function destinationsFor(delivery) {
  const current = delivery.coordinator && delivery.coordinator._id ? delivery.coordinator._id : delivery.coordinator;
  return User.find({ role: "coordinator", status: "active", _id: { $ne: current } })
    .select("name")
    .sort({ name: 1 })
    .lean();
}

async function outcomeFor(user, delivery) {
  const view = await foodOutcome.outcomeView(delivery);
  const actions = actionsFor(user, delivery);
  return {
    ...view,
    actions,
    destinations: actions.requestDestination ? await destinationsFor(delivery) : []
  };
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
  if (!updated) {
    // Confirmed a moment ago, or something was recorded first (only possible in older records).
    const latest = await Delivery.findById(delivery._id);
    if (!latest || alreadyConfirmed(latest)) throw alreadyConfirmedError();
    throw new ApiError(409, "OUTCOME_CHANGED", "Something was already recorded for this food, so what arrived can't be confirmed as a whole. Ask an admin to correct it.");
  }
  await outcomeNotify.notifyArrivalConfirmed(updated, req.user);
  res.json({
    success: true,
    message: updated.donor ? "What arrived is confirmed. We've let the donor know." : "What arrived is confirmed.",
    data: await outcomeFor(req.user, updated)
  });
}

const notEnoughLeft = (remaining, unit) =>
  new ApiError(409, "NOT_ENOUGH_LEFT", `Only ${amountText(remaining, unit)} is left to record.`);

// POST /api/pickups/:id/outcome/distributions
//   body: { quantity, peopleServed, area, distributedOn }
// The street outreach group that received the food records what it handed out: totals only, one
// entry each time, until nothing remains. Nothing about the people served is taken, so any other
// field is refused. The amounts are checked against what remains as they are saved.
async function recordDistribution(req, res) {
  const delivery = await findVisibleOutcome(req);
  if (!isReceivingOutreach(req.user, delivery)) {
    throw new ApiError(403, "NOT_ALLOWED", "Only the outreach group that received this food can record what it handed out.");
  }
  if (remainingOf(delivery) === 0) throw new ApiError(409, "NOTHING_LEFT", "All of this food is already recorded.");
  const { error, distribution } = foodOutcome.readDistribution(req.body, { unit: delivery.unit, deliveredAt: delivery.deliveredAt });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const saved = await foodOutcome.recordDistribution(delivery, distribution, req.user);
  if (saved.busy) throw new ApiError(409, "TRY_AGAIN", "Someone changed this food's outcome at the same moment. Try again.");
  if (!saved.delivery) throw notEnoughLeft(saved.remaining, delivery.unit);
  await outcomeNotify.notifyDistribution(saved.delivery, distribution, req.user);
  res.status(201).json({
    success: true,
    message: saved.delivery.donor ? "Distribution saved. We've let the donor know." : "Distribution saved.",
    data: await outcomeFor(req.user, saved.delivery)
  });
}

const confirmFirstError = (what) =>
  new ApiError(409, "CONFIRM_FIRST", `Confirm what arrived before recording ${what}.`);

// POST /api/pickups/:id/outcome/disposals
//   body: { quantity, reason, note }
// The coordinator who received the food throws away some of what is still remaining. For an
// orphanage this comes after the confirmation, because confirming sets the parts once. The amount is
// checked against what remains as it is saved, so two requests can't use the same food.
async function recordDisposal(req, res) {
  const delivery = await findVisibleOutcome(req);
  if (!isReceivingCoordinator(req.user, delivery)) {
    throw new ApiError(403, "NOT_ALLOWED", "Only the coordinator who received this food can record a disposal.");
  }
  if (needsConfirmationFirst(delivery)) throw confirmFirstError("a disposal");
  if (remainingOf(delivery) === 0) throw new ApiError(409, "NOTHING_LEFT", "All of this food is already recorded.");
  const { error, disposal } = foodOutcome.readDisposal(req.body, { unit: delivery.unit });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const saved = await foodOutcome.recordDisposal(delivery, disposal, req.user);
  if (saved.busy) throw new ApiError(409, "TRY_AGAIN", "Someone changed this food's outcome at the same moment. Try again.");
  if (!saved.delivery) throw notEnoughLeft(saved.remaining, delivery.unit);
  await outcomeNotify.notifyDisposal(saved.delivery, disposal, req.user);
  res.status(201).json({
    success: true,
    message: saved.delivery.donor ? "Disposal saved. We've let the donor know." : "Disposal saved.",
    data: await outcomeFor(req.user, saved.delivery)
  });
}

// POST /api/pickups/:id/outcome/shortages
//   body: { quantity, reason, note }
// A shortage found after delivery, recorded the same way as a disposal.
async function recordShortage(req, res) {
  const delivery = await findVisibleOutcome(req);
  if (!isReceivingCoordinator(req.user, delivery)) {
    throw new ApiError(403, "NOT_ALLOWED", "Only the coordinator who received this food can record a shortage.");
  }
  if (needsConfirmationFirst(delivery)) throw confirmFirstError("a shortage");
  if (remainingOf(delivery) === 0) throw new ApiError(409, "NOTHING_LEFT", "All of this food is already recorded.");
  const { error, shortage } = foodOutcome.readShortage(req.body, { unit: delivery.unit });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const saved = await foodOutcome.recordShortage(delivery, shortage, req.user);
  if (saved.busy) throw new ApiError(409, "TRY_AGAIN", "Someone changed this food's outcome at the same moment. Try again.");
  if (!saved.delivery) throw notEnoughLeft(saved.remaining, delivery.unit);
  await outcomeNotify.notifyShortage(saved.delivery, shortage, req.user);
  res.status(201).json({
    success: true,
    message: saved.delivery.donor ? "Shortage saved. We've let the donor know." : "Shortage saved.",
    data: await outcomeFor(req.user, saved.delivery)
  });
}

module.exports = {
  getPickupOutcome,
  confirmArrival,
  recordDistribution,
  recordDisposal,
  recordShortage,
  // Shared with the request routes (#149): the same visibility and receiving-coordinator rules.
  findVisibleOutcome,
  isReceivingCoordinator,
  needsConfirmationFirst,
  remainingOf
};
