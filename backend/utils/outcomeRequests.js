// Change requests: a correction or a destination change, reviewed by an admin.
// This file only CHECKS a request or a decision. Nothing changes the food until an admin approves.
const mongoose = require("mongoose");
const { OUTCOME_PARTS } = require("../models/Delivery");
const { REQUEST_TYPES } = require("../models/OutcomeRequest");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const { CONTINUOUS_UNITS, amountText } = require("./units");

const textOf = (value) => (typeof value === "string" ? value.trim() : "");
const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);
const bodyOf = (body) => (body && typeof body === "object" && !Array.isArray(body) ? body : {});
const isBlank = (value) => value === undefined || value === null || value === "";

const CORRECTION_FIELDS = ["type", "reason", "parts"];
const DESTINATION_FIELDS = ["type", "reason", "destinationCoordinator", "quantity"];
const DECISION_FIELDS = ["decision", "note"];
const DECISIONS = ["approved", "rejected"];

// Counted units (plate, box…) need whole numbers; weighed units may have decimals.
const wholeNumberProblem = (value, label, unit) =>
  CONTINUOUS_UNITS.includes(unit) || Number.isInteger(value)
    ? null
    : `${label} must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.`;

// A correction: new amounts for some parts, e.g. { accepted: 14, disputed: 1 }.
// Returns { error } or { parts }.
function readCorrection(input, { delivery, unit }) {
  const { parts } = input;
  if (!parts || typeof parts !== "object" || Array.isArray(parts)) {
    return { error: "Enter the amounts that should be corrected." };
  }
  const keys = Object.keys(parts);
  if (keys.length === 0) return { error: "Enter at least one amount to correct." };
  const unknown = keys.find((part) => !OUTCOME_PARTS.includes(part));
  if (unknown) return { error: `"${unknown}" is not a part of a food outcome.` };

  for (const [part, value] of Object.entries(parts)) {
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      return { error: `${part} must be a number of 0 or more.` };
    }
    const problem = wholeNumberProblem(value, part, unit);
    if (problem) return { error: problem };
  }
  if (!Object.values(parts).some((value) => value > 0)) return { error: "Enter at least one amount above 0." };

  const delivered = Number(delivery && delivery.deliveredQuantity);
  const total = Object.values(parts).reduce((sum, value) => sum + value, 0);
  if (Number.isFinite(delivered) && total > delivered) {
    return { error: `The corrected amounts add up to ${total}, which is more than the ${delivered} delivered.` };
  }
  return { parts: { ...parts } };
}

// A destination change: move some remaining food to another coordinator.
// Returns { error } or { quantity }.
function readDestinationChange(input, { delivery, remaining, unit }) {
  const current = delivery && delivery.coordinator && delivery.coordinator._id
    ? delivery.coordinator._id
    : delivery && delivery.coordinator;
  if (!mongoose.isValidObjectId(input.destinationCoordinator)) {
    return { error: "Choose the coordinator who should receive the food." };
  }
  if (current && String(input.destinationCoordinator) === String(current)) {
    return { error: "The food is already with this coordinator." };
  }
  if (typeof remaining !== "number" || remaining <= 0) return { error: "There is no remaining food to move." };

  const { quantity } = input;
  if (isBlank(quantity)) return { error: "Enter how much should be moved." };
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
    return { error: "How much should be moved must be a number more than 0." };
  }
  const problem = wholeNumberProblem(quantity, "How much should be moved", unit);
  if (problem) return { error: problem };
  if (quantity > remaining) return { error: `Only ${amountText(remaining, unit)} is still remaining.` };
  return { quantity };
}

// Checks one request.
//   body: { type: "correction", reason, parts }
//      or { type: "destination_change", reason, destinationCoordinator, quantity }
// Returns { error } or { request } ready to save.
function readOutcomeRequest(body, { delivery, remaining, unit }) {
  const input = bodyOf(body);
  const { type } = input;
  if (!REQUEST_TYPES.includes(type)) return { error: "Choose a correction or a destination change." };
  const isCorrection = type === "correction";

  const allowed = isCorrection ? CORRECTION_FIELDS : DESTINATION_FIELDS;
  const extra = Object.keys(input).find((field) => !allowed.includes(field));
  if (extra) return { error: `"${extra}" can't be sent with ${isCorrection ? "a correction" : "a destination change"}.` };

  const reason = textOf(input.reason);
  if (!reason) return { error: "Say why this change is needed." };
  if (reason.length > 1000) return { error: "Keep the reason to 1000 characters." };

  if (isCorrection) {
    const read = readCorrection(input, { delivery, unit });
    if (read.error) return read;
    return { request: { type, reason, parts: read.parts, destinationCoordinator: null, quantity: null } };
  }

  const read = readDestinationChange(input, { delivery, remaining, unit });
  if (read.error) return read;
  return {
    request: { type, reason, parts: null, destinationCoordinator: input.destinationCoordinator, quantity: read.quantity }
  };
}

// Who may ask:
//   correction         -> the donor whose food it was, or the coordinator who received it
//   destination change -> only the coordinator who received it
// Admins decide requests; they don't make them.
function mayRequest(user, delivery, type) {
  if (!user || !delivery) return false;
  const receiving = user.role === "coordinator" && user.status === "active" && sameId(delivery.coordinator, user._id);
  if (type === "correction") {
    return receiving || (FOOD_POSTER_ROLES.includes(user.role) && sameId(delivery.donor, user._id));
  }
  if (type === "destination_change") return receiving;
  return false;
}

// Checks an admin's decision.
//   body: { decision: "approved" | "rejected", note }
// Returns { error } or { decision, note }.
function readDecision(body) {
  const input = bodyOf(body);
  const extra = Object.keys(input).find((field) => !DECISION_FIELDS.includes(field));
  if (extra) return { error: `Only the decision and note are sent: "${extra}" can't be sent.` };

  if (!DECISIONS.includes(input.decision)) return { error: "Choose to approve or reject the request." };
  const note = textOf(input.note);
  if (!note) return { error: "Say why you made this decision." };
  if (note.length > 1000) return { error: "Keep the note to 1000 characters." };
  return { decision: input.decision, note };
}

module.exports = { readOutcomeRequest, readDecision, mayRequest, DECISIONS };
