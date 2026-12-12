// #99 Corrections and destination changes (Round 6): creating and listing requests. An admin
// reviews them later; nothing in this file changes an outcome amount.
const OutcomeRequest = require("../models/OutcomeRequest");
const { OUTCOME_PARTS } = require("../models/Delivery");
const { ApiError } = require("../utils/apiResponse");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const { readOutcomeRequest } = require("../utils/outcomeRequests");
const {
  findVisibleOutcome,
  isReceivingCoordinator,
  remainingOf
} = require("./foodOutcomeController");

const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);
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

// A correction: the donor whose food it was, or the coordinator who received it. A destination
// change: only the receiving coordinator. An admin reviews requests; they don't create them.
function mayRequest(user, delivery, type) {
  if (type === "correction") {
    return isReceivingCoordinator(user, delivery)
      || (FOOD_POSTER_ROLES.includes(user.role) && sameId(delivery.donor, user._id));
  }
  if (type === "destination_change") return isReceivingCoordinator(user, delivery);
  return false;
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

  const { error, request } = readOutcomeRequest(req.body, {
    delivery,
    remaining: remainingOf(delivery),
    unit: delivery.unit
  });
  if (error) throw new ApiError(400, "VALIDATION_ERROR", error);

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

module.exports = { createRequest, listForPickup, listRequests };
