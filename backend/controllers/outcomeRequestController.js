// #99 Corrections and destination changes (Round 6): creating, listing and deciding requests.
// Nothing changes until an admin approves; the decision is kept with the request, and every amount
// change goes through the same conditional updates as the rest of the outcome code.
const OutcomeRequest = require("../models/OutcomeRequest");
const Delivery = require("../models/Delivery");
const User = require("../models/User");
const { OUTCOME_PARTS } = require("../models/Delivery");
const { ApiError } = require("../utils/apiResponse");
const foodOutcome = require("../utils/foodOutcome");
const outcomeNotify = require("../utils/outcomeNotify");
const { readOutcomeRequest, readDecision, mayRequest } = require("../utils/outcomeRequests");
const {
  findVisibleOutcome,
  needsConfirmationFirst,
  remainingOf
} = require("./foodOutcomeController");

const LABELS = { correction: "correction", destination_change: "destination change" };

// An orphanage's food takes requests only after the orphanage confirmed what arrived: confirming
// sets the parts once, so a change applied before it would be overwritten or push the parts past
// the delivered amount.
const confirmFirstError = (type) => new ApiError(
  409,
  "CONFIRM_FIRST",
  `The orphanage must confirm what arrived before a ${LABELS[type] || "change"} can be requested.`
);

const textOf = (value) => (typeof value === "string" ? value.trim() : "");
const person = (user) => (user && user.name !== undefined ? { _id: user._id, name: user.name } : null);

const REQUEST_POPULATE = [
  { path: "requestedBy", select: "name" },
  { path: "destinationCoordinator", select: "name" },
  { path: "decision.by", select: "name" },
  { path: "delivery", select: "foodName unit" }
];

// One request in the words a screen shows. Names only, never emails or phone numbers.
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

// POST /api/pickups/:id/outcome-requests
//   body: { type, reason, parts }  or  { type, reason, destinationCoordinator, quantity }
async function createRequest(req, res) {
  const delivery = await findVisibleOutcome(req);
  const type = req.body && req.body.type;

  // An unknown type gets the validator's 400; a known one must be allowed for this user.
  if (OutcomeRequest.REQUEST_TYPES.includes(type) && !mayRequest(req.user, delivery, type)) {
    const message = type === "correction"
      ? "Only the donor whose food it was or the coordinator who received it can request a correction."
      : "Only the coordinator who received this food can request a destination change.";
    throw new ApiError(403, "NOT_ALLOWED", message);
  }
  if (OutcomeRequest.REQUEST_TYPES.includes(type) && needsConfirmationFirst(delivery)) throw confirmFirstError(type);

  const { error, request } = readOutcomeRequest(req.body, {
    delivery,
    remaining: remainingOf(delivery),
    unit: delivery.unit
  });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  if (request.type === "destination_change") {
    const destination = await User.exists({
      _id: request.destinationCoordinator,
      role: "coordinator",
      status: "active"
    });
    if (!destination) {
      throw new ApiError(400, "VALIDATION_ERROR", "Choose an approved coordinator to receive the food.");
    }
  }

  const pending = await OutcomeRequest.findOne({ delivery: delivery._id, type, status: "pending" });
  if (pending) {
    const label = type === "correction" ? "correction" : "destination change";
    throw new ApiError(409, "REQUEST_PENDING", `There is already a pending ${label} for this food.`);
  }

  const saved = await OutcomeRequest.create({
    delivery: delivery._id,
    requestedBy: req.user._id,
    ...request
  });
  await saved.populate(REQUEST_POPULATE);
  res.status(201).json({
    success: true,
    message: "Request sent to an admin for review.",
    data: requestView(saved)
  });
}

// GET /api/pickups/:id/outcome-requests
// The same people who may read the outcome may read its requests.
async function listForPickup(req, res) {
  const delivery = await findVisibleOutcome(req);
  const requests = await OutcomeRequest.find({ delivery: delivery._id })
    .sort({ createdAt: -1, _id: -1 })
    .populate(REQUEST_POPULATE);
  res.json({ success: true, data: { requests: requests.map(requestView) } });
}

// GET /api/outcome-requests?status=pending
// The admin's review list. There is no owner condition here, because only an admin gets this far.
async function listRequests(req, res) {
  if (req.user.role !== "admin") {
    throw new ApiError(403, "NOT_ALLOWED", "Only an admin can review outcome requests.");
  }
  const status = textOf(req.query.status);
  if (status && !OutcomeRequest.REQUEST_STATUSES.includes(status)) {
    throw new ApiError(400, "VALIDATION_ERROR", `Choose a status: ${OutcomeRequest.REQUEST_STATUSES.join(", ")}.`);
  }

  const filter = status ? { status } : {};
  const requests = await OutcomeRequest.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(100)
    .populate(REQUEST_POPULATE);
  res.json({ success: true, data: { requests: requests.map(requestView) } });
}

// Takes the pending request only once; a second decision gets 409. If the amounts can no longer be
// applied (the food changed since the request), the claim is released and the request waits again.
async function claim(requestId, decision, admin, note) {
  return OutcomeRequest.findOneAndUpdate(
    { _id: requestId, status: "pending" },
    { $set: { status: decision, decision: { by: admin._id, at: new Date(), note } } },
    { new: true }
  ).populate(REQUEST_POPULATE);
}

async function release(requestId, decision) {
  await OutcomeRequest.updateOne(
    { _id: requestId, status: decision },
    { $set: { status: "pending" }, $unset: { decision: 1 } }
  );
}

// POST /api/outcome-requests/:id/decision
//   body: { decision: "approved" | "rejected", note }
// Admin only. Approving applies the request; rejecting changes no food. Both keep who decided, when
// and why on the request.
async function decideRequest(req, res) {
  if (req.user.role !== "admin") {
    throw new ApiError(403, "NOT_ALLOWED", "Only an admin can decide outcome requests.");
  }
  const { error, decision, note } = readDecision(req.body);
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

  const request = await OutcomeRequest.findById(req.params.id).populate(REQUEST_POPULATE);
  if (!request) throw new ApiError(404, "NOT_FOUND", "This request doesn't exist.");
  if (request.status !== "pending") {
    throw new ApiError(409, "ALREADY_DECIDED", "This request has already been decided.");
  }

  const delivery = await Delivery.findById(request.delivery && request.delivery._id ? request.delivery._id : request.delivery);
  if (!delivery) throw new ApiError(404, "NOT_FOUND", "The food record for this request no longer exists.");
  // A request made before this rule existed waits until the orphanage confirms. Rejecting is
  // always fine: it changes no food.
  if (decision === "approved" && needsConfirmationFirst(delivery)) {
    throw new ApiError(409, "CONFIRM_FIRST", "The orphanage hasn't confirmed what arrived yet, so this can't be applied. The request stays pending.");
  }

  const claimed = await claim(request._id, decision, req.user, note);
  if (!claimed) throw new ApiError(409, "ALREADY_DECIDED", "This request has already been decided.");

  if (decision === "approved") {
    let saved;
    if (request.type === "correction") {
      // Only the parts the requester named are changed; every other part stays as it is.
      const stored = request.parts && request.parts.toObject ? request.parts.toObject() : request.parts || {};
      const changes = Object.fromEntries(Object.entries(stored).filter(([, value]) => typeof value === "number"));
      saved = await foodOutcome.setParts(delivery, changes, {
        $push: {
          outcomeLog: { type: "correction", actor: req.user._id, parts: changes, at: claimed.decision.at }
        }
      });
    } else {
      const destination = (request.destinationCoordinator && request.destinationCoordinator.name) || "another coordinator";
      saved = await foodOutcome.addToParts(delivery, { redirected: request.quantity }, {
        $push: {
          outcomeLog: {
            type: "redirected",
            actor: req.user._id,
            quantity: request.quantity,
            parts: { redirected: request.quantity },
            note: `Moved to ${destination}`,
            at: claimed.decision.at
          }
        }
      });
    }

    if (!saved.delivery) {
      await release(request._id, decision);
      if (saved.busy) {
        throw new ApiError(409, "TRY_AGAIN", "Someone changed this food's outcome at the same moment. Try again.");
      }
      throw new ApiError(409, "BALANCE_CHANGED", "The food changed after this request was made, so it can't be applied. The request is pending again.");
    }

    await outcomeNotify.notifyRequestDecision(claimed, saved.delivery);
    if (request.type === "destination_change") {
      // The message says who is sending the food, so the receiving organization's name is needed.
      await saved.delivery.populate({ path: "coordinator", select: "name" });
      await outcomeNotify.notifyDestination(claimed, saved.delivery);
    }
  } else {
    await outcomeNotify.notifyRequestDecision(claimed, delivery);
  }

  res.json({
    success: true,
    message: decision === "approved" ? "Request approved." : "Request rejected.",
    data: requestView(claimed)
  });
}

module.exports = { createRequest, listForPickup, listRequests, decideRequest };
