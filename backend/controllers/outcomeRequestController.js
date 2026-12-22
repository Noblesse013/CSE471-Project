// Change requests: create, list and decide corrections and destination changes.
// Nothing changes the food until an admin approves. The decision (who, when, why) is kept on the request.
// The checks live in utils/outcomeRequests.js.
const OutcomeRequest = require("../models/OutcomeRequest");
const Delivery = require("../models/Delivery");
const User = require("../models/User");
const { OUTCOME_PARTS } = require("../models/Delivery");
const { ApiError } = require("../utils/apiResponse");
const foodOutcome = require("../utils/foodOutcome");
const outcomeNotify = require("../utils/outcomeNotify");
const { readOutcomeRequest, readDecision, mayRequest } = require("../utils/outcomeRequests");
const { findVisibleOutcome, needsConfirmationFirst, remainingOf } = require("./foodOutcomeController");

const LABELS = { correction: "correction", destination_change: "destination change" };

const textOf = (value) => (typeof value === "string" ? value.trim() : "");
const idOf = (value) => (value && value._id ? value._id : value);
const person = (user) => (user && user.name !== undefined ? { _id: user._id, name: user.name } : null);

const REQUEST_POPULATE = [
  { path: "requestedBy", select: "name" },
  { path: "destinationCoordinator", select: "name" },
  { path: "decision.by", select: "name" },
  { path: "delivery", select: "foodName unit" }
];

// One request for the screen. Names only, never emails or phone numbers.
function requestView(request) {
  const delivery = request.delivery && request.delivery._id ? request.delivery : null;
  const parts = request.parts
    ? Object.fromEntries(OUTCOME_PARTS.map((part) => [part, request.parts[part] || 0]))
    : null;
  return {
    _id: request._id,
    delivery: delivery
      ? { _id: delivery._id, foodName: delivery.foodName, unit: delivery.unit }
      : request.delivery,
    requestedBy: person(request.requestedBy),
    type: request.type,
    reason: request.reason,
    parts,
    destinationCoordinator: person(request.destinationCoordinator),
    quantity: request.quantity,
    status: request.status,
    decision: request.decision
      ? { by: person(request.decision.by), at: request.decision.at, note: request.decision.note }
      : null,
    createdAt: request.createdAt,
    updatedAt: request.updatedAt
  };
}

const onlyAdmin = (user, what) => {
  if (user.role !== "admin") throw new ApiError(403, "NOT_ALLOWED", `Only an admin can ${what} outcome requests.`);
};

// POST /api/pickups/:id/outcome-requests
//   body: { type, reason, parts }  or  { type, reason, destinationCoordinator, quantity }
async function createRequest(req, res) {
  const delivery = await findVisibleOutcome(req);
  const type = req.body && req.body.type;

  // A known type must be allowed for this user. (An unknown type gets a 400 from the check below.)
  if (OutcomeRequest.REQUEST_TYPES.includes(type)) {
    if (!mayRequest(req.user, delivery, type)) {
      const message = type === "correction"
        ? "Only the donor whose food it was or the coordinator who received it can request a correction."
        : "Only the coordinator who received this food can request a destination change.";
      throw new ApiError(403, "NOT_ALLOWED", message);
    }
    // An orphanage must confirm first, because confirming sets the parts.
    if (needsConfirmationFirst(delivery)) {
      throw new ApiError(409, "CONFIRM_FIRST", `The orphanage must confirm what arrived before a ${LABELS[type]} can be requested.`);
    }
  }

  const { error, request } = readOutcomeRequest(req.body, {
    delivery,
    remaining: remainingOf(delivery),
    unit: delivery.unit
  });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  if (request.type === "destination_change") {
    const destination = await User.exists({ _id: request.destinationCoordinator, role: "coordinator", status: "active" });
    if (!destination) throw new ApiError(400, "VALIDATION_ERROR", "Choose an approved coordinator to receive the food.");
  }

  // Only one pending request of each type per food.
  const pending = await OutcomeRequest.findOne({ delivery: delivery._id, type, status: "pending" });
  if (pending) throw new ApiError(409, "REQUEST_PENDING", `There is already a pending ${LABELS[type]} for this food.`);

  const saved = await OutcomeRequest.create({ delivery: delivery._id, requestedBy: req.user._id, ...request });
  await saved.populate(REQUEST_POPULATE);
  res.status(201).json({ success: true, message: "Request sent to an admin for review.", data: requestView(saved) });
}

// GET /api/pickups/:id/outcome-requests
// Whoever may see the outcome may see its requests.
async function listForPickup(req, res) {
  const delivery = await findVisibleOutcome(req);
  const requests = await OutcomeRequest.find({ delivery: delivery._id })
    .sort({ createdAt: -1, _id: -1 })
    .populate(REQUEST_POPULATE);
  res.json({ success: true, data: { requests: requests.map(requestView) } });
}

// GET /api/outcome-requests?status=pending
// The admin's review list.
async function listRequests(req, res) {
  onlyAdmin(req.user, "review");
  const status = textOf(req.query.status);
  if (status && !OutcomeRequest.REQUEST_STATUSES.includes(status)) {
    throw new ApiError(400, "VALIDATION_ERROR", `Choose a status: ${OutcomeRequest.REQUEST_STATUSES.join(", ")}.`);
  }

  const requests = await OutcomeRequest.find(status ? { status } : {})
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .populate(REQUEST_POPULATE);
  res.json({ success: true, data: { requests: requests.map(requestView) } });
}

// Marks a pending request as decided, only once. Returns null if someone decided it first.
function claim(requestId, decision, admin, note) {
  return OutcomeRequest.findOneAndUpdate(
    { _id: requestId, status: "pending" },
    { $set: { status: decision, decision: { by: admin._id, at: new Date(), note } } },
    { new: true }
  ).populate(REQUEST_POPULATE);
}

// Puts a claimed request back to pending (used when approving fails).
async function release(requestId, decision) {
  await OutcomeRequest.updateOne(
    { _id: requestId, status: decision },
    { $set: { status: "pending" }, $unset: { decision: 1 } }
  );
}

// Applies an approved request to the food. Returns the save result ({ delivery } on success).
function applyRequest(request, delivery, admin, at) {
  if (request.type === "correction") {
    // Only the parts the requester named change; the rest stay as they are.
    const stored = request.parts && request.parts.toObject ? request.parts.toObject() : request.parts || {};
    const changes = Object.fromEntries(Object.entries(stored).filter(([, value]) => typeof value === "number"));
    return foodOutcome.setParts(delivery, changes, {
      $push: { outcomeLog: { type: "correction", actor: admin._id, parts: changes, at } }
    });
  }

  const destination = (request.destinationCoordinator && request.destinationCoordinator.name) || "another coordinator";
  return foodOutcome.addToParts(delivery, { redirected: request.quantity }, {
    $push: {
      outcomeLog: {
        type: "redirected",
        actor: admin._id,
        quantity: request.quantity,
        parts: { redirected: request.quantity },
        note: `Moved to ${destination}`,
        at
      }
    }
  });
}

// POST /api/outcome-requests/:id/decision
//   body: { decision: "approved" | "rejected", note }
// Admin only. Approving changes the food; rejecting changes nothing.
async function decideRequest(req, res) {
  onlyAdmin(req.user, "decide");
  const { error, decision, note } = readDecision(req.body);
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const request = await OutcomeRequest.findById(req.params.id).populate(REQUEST_POPULATE);
  if (!request) throw new ApiError(404, "NOT_FOUND", "This request doesn't exist.");
  if (request.status !== "pending") throw new ApiError(409, "ALREADY_DECIDED", "This request has already been decided.");

  const delivery = await Delivery.findById(idOf(request.delivery));
  if (!delivery) throw new ApiError(404, "NOT_FOUND", "The food record for this request no longer exists.");
  // An older request waits until the orphanage confirms. Rejecting is always fine.
  if (decision === "approved" && needsConfirmationFirst(delivery)) {
    throw new ApiError(409, "CONFIRM_FIRST", "The orphanage hasn't confirmed what arrived yet, so this can't be applied. The request stays pending.");
  }

  const claimed = await claim(request._id, decision, req.user, note);
  if (!claimed) throw new ApiError(409, "ALREADY_DECIDED", "This request has already been decided.");

  if (decision === "rejected") {
    await outcomeNotify.notifyRequestDecision(claimed, delivery);
  } else {
    const saved = await applyRequest(request, delivery, req.user, claimed.decision.at);
    if (!saved.delivery) {
      await release(request._id, decision);
      if (saved.busy) throw new ApiError(409, "TRY_AGAIN", "Someone changed this food's outcome at the same moment. Try again.");
      throw new ApiError(409, "BALANCE_CHANGED", "The food changed after this request was made, so it can't be applied. The request is pending again.");
    }

    await outcomeNotify.notifyRequestDecision(claimed, saved.delivery);
    if (request.type === "destination_change") {
      // The message names who is sending the food.
      await saved.delivery.populate({ path: "coordinator", select: "name" });
      await outcomeNotify.notifyDestination(claimed, saved.delivery);
    }
  }

  res.json({
    success: true,
    message: decision === "approved" ? "Request approved." : "Request rejected.",
    data: requestView(claimed)
  });
}

module.exports = { createRequest, listForPickup, listRequests, decideRequest };
