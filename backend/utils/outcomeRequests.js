// #99 Corrections and destination changes are reviewed requests (Round 6 foundation): this file
// validates a request before it is saved. No amount changes here; approval comes later.
const mongoose = require("mongoose");
const { OUTCOME_PARTS } = require("../models/Delivery");
const { REQUEST_TYPES } = require("../models/OutcomeRequest");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const { CONTINUOUS_UNITS, amountText } = require("./units");

const textOf = (value) => (typeof value === "string" ? value.trim() : "");
const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);

const CORRECTION_FIELDS = ["type", "reason", "parts"];
const DESTINATION_FIELDS = ["type", "reason", "destinationCoordinator", "quantity"];
// What an admin sends when deciding a request.
const DECISION_FIELDS = ["decision", "note"];
const DECISIONS = ["approved", "rejected"];

// A whole-number check that only applies to counted units (plate, box…). Weighed units may have
// decimals, exactly like every other food amount in the app.
function validAmount(value, unit) {
  return Number.isFinite(value) && value >= 0 && (CONTINUOUS_UNITS.includes(unit) || Number.isInteger(value));
}

// #99 Checks one correction or destination-change request.
//   body: { type, reason, parts }  or  { type, reason, destinationCoordinator, quantity }
// Returns { error } with a message for the screen, or { request } ready to save.
function readOutcomeRequest(body, { delivery, remaining, unit }) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const { type } = input;
  if (!REQUEST_TYPES.includes(type)) return { error: "Choose a correction or a destination change." };

  const allowedFields = type === "correction" ? CORRECTION_FIELDS : DESTINATION_FIELDS;
  const extra = Object.keys(input).find((field) => !allowedFields.includes(field));
  if (extra) {
    const name = type === "correction" ? "a correction" : "a destination change";
    return { error: `"${extra}" can't be sent with ${name}.` };
  }

  const reason = textOf(input.reason);
  if (!reason) return { error: "Say why this change is needed." };
  if (reason.length > 1000) return { error: "Keep the reason to 1000 characters." };

  if (type === "correction") {
    const parts = input.parts;
    if (!parts || typeof parts !== "object" || Array.isArray(parts)) {
      return { error: "Enter the amounts that should be corrected." };
    }
    const keys = Object.keys(parts);
    if (keys.length === 0) return { error: "Enter at least one amount to correct." };
    const unknown = keys.find((part) => !OUTCOME_PARTS.includes(part));
    if (unknown) return { error: `"${unknown}" is not a part of a food outcome.` };

    const corrected = {};
    for (const [part, value] of Object.entries(parts)) {
      if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
        return { error: `${part} must be a number of 0 or more.` };
      }
      if (!validAmount(value, unit)) {
        return { error: `${part} must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.` };
      }
      corrected[part] = value;
    }
    if (!Object.values(corrected).some((value) => value > 0)) return { error: "Enter at least one amount above 0." };

    const delivered = Number(delivery && delivery.deliveredQuantity);
    const total = Object.values(corrected).reduce((sum, value) => sum + value, 0);
    if (Number.isFinite(delivered) && total > delivered) {
      return { error: `The corrected amounts add up to ${total}, which is more than the ${delivered} delivered.` };
    }
    return { request: { type, reason, parts: corrected, destinationCoordinator: null, quantity: null } };
  }

  const current = delivery && delivery.coordinator && delivery.coordinator._id
    ? delivery.coordinator._id
    : delivery && delivery.coordinator;
  if (!mongoose.isValidObjectId(input.destinationCoordinator)) {
    return { error: "Choose the coordinator who should receive the food." };
  }
  if (current && String(input.destinationCoordinator) === String(current)) {
    return { error: "The food is already with this coordinator." };
  }
  if (typeof remaining !== "number" || remaining <= 0) {
    return { error: "There is no remaining food to move." };
  }

  const { quantity } = input;
  if (quantity === undefined || quantity === null || quantity === "") {
    return { error: "Enter how much should be moved." };
  }
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
    return { error: "How much should be moved must be a number more than 0." };
  }
  if (!validAmount(quantity, unit)) {
    return { error: `How much should be moved must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.` };
  }
  if (quantity > remaining) {
    return { error: `Only ${amountText(remaining, unit)} is still remaining.` };
  }

  return {
    request: {
      type,
      reason,
      parts: null,
      destinationCoordinator: input.destinationCoordinator,
      quantity
    }
  };
}

// #99 Who may ask for each kind of request. A correction: the donor (or host) whose food it was, or
// the coordinator who received it. A destination change: only the receiving coordinator. Admins
// review requests; they don't create them. Shared with the outcome card, which uses it to show only
// the buttons the server would accept.
function mayRequest(user, delivery, type) {
  if (!user || !delivery) return false;
  const receiving = user.role === "coordinator" && user.status === "active" && sameId(delivery.coordinator, user._id);
  if (type === "correction") {
    return receiving || (FOOD_POSTER_ROLES.includes(user.role) && sameId(delivery.donor, user._id));
  }
  if (type === "destination_change") return receiving;
  return false;
}

// #99 Checks an admin's decision on a request.
//   body: { decision: "approved" | "rejected", note }
// Returns { error } with a message for the screen, or { decision, note } ready to save.
function readDecision(body) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const extra = Object.keys(input).find((field) => !DECISION_FIELDS.includes(field));
  if (extra) return { error: `Only the decision and note are sent: "${extra}" can't be sent.` };

  if (!DECISIONS.includes(input.decision)) return { error: "Choose to approve or reject the request." };
  const note = textOf(input.note);
  if (!note) return { error: "Say why you made this decision." };
  if (note.length > 1000) return { error: "Keep the note to 1000 characters." };
  return { decision: input.decision, note };
}

module.exports = { readOutcomeRequest, readDecision, mayRequest, DECISIONS };
