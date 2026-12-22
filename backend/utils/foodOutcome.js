// Food outcomes: what happened to food after it was delivered.
// This file holds the ONE balance rule that every page agrees on:
//
//   delivered = shortage + accepted + distributed + rejectedUnsafe + disputed + disposed
//             + redirected + remaining
//
// "remaining" is never stored. It is worked out from the other parts, so it can't disagree with them.
const Delivery = require("../models/Delivery");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const User = require("../models/User");
const { CONTINUOUS_UNITS, amountText } = require("./units");
const { isValidDateString, todayInDhaka, dhakaDateOf } = require("./availability");

const { OUTCOME_PARTS, DISPUTE_REASONS, DISPOSAL_REASONS } = Delivery;

// ---------- Small helpers ----------

// Rounds to 6 decimals, so 0.1 kg + 0.2 kg is exactly 0.3 kg.
const roundAmount = (value) => Math.round(value * 1e6) / 1e6;

const textOf = (value) => (typeof value === "string" ? value.trim() : "");
const isBlank = (value) => value === undefined || value === null || value === "";
const isNumber = (value) => typeof value === "number" && Number.isFinite(value);
const bodyOf = (body) => (body && typeof body === "object" && !Array.isArray(body) ? body : {});
const idOf = (value) => (value && value._id ? value._id : value) || null;

// The first field of `input` that is not in `allowed`, or undefined.
const extraField = (input, allowed) => Object.keys(input).find((field) => !allowed.includes(field));

// Boxes and plates must be whole numbers; only kg-style units can have decimals.
function wholeNumberProblem(value, label, unit) {
  if (CONTINUOUS_UNITS.includes(unit) || Number.isInteger(value)) return null;
  return `${label} must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.`;
}

// Reads an amount that must be more than 0, e.g. label "How much was thrown away".
// Returns { error } or { quantity }.
function readAmount(value, label, unit) {
  if (isBlank(value)) return { error: `Enter ${label.charAt(0).toLowerCase()}${label.slice(1)}.` };
  if (!isNumber(value) || value <= 0) return { error: `${label} must be a number more than 0.` };
  const problem = wholeNumberProblem(value, label, unit);
  if (problem) return { error: problem };
  return { quantity: roundAmount(value) };
}

// "2026-12-12" -> "12 Dec 2026"
const dayText = (day) => new Date(`${day}T00:00:00+06:00`)
  .toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" });

// ---------- The balance rule ----------

// Every part as a number. A part that was never set counts as 0.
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

// Why these parts break the rule, or null when they keep it.
//   balanceProblem(20, { accepted: 15, disputed: 3 }) -> null
function balanceProblem(delivered, quantities = {}) {
  if (!isNumber(delivered) || delivered <= 0) return "The delivered amount must be a number greater than 0.";
  for (const [part, value] of Object.entries(quantities)) {
    if (!OUTCOME_PARTS.includes(part)) return `"${part}" is not a part of a food outcome.`;
    if (!isNumber(value) || value < 0) return `${part} must be a number of 0 or more.`;
  }
  const used = roundAmount(OUTCOME_PARTS.reduce((sum, part) => sum + (quantities[part] || 0), 0));
  if (used > roundAmount(delivered)) {
    return `The parts add up to ${used}, which is more than the ${roundAmount(delivered)} delivered.`;
  }
  return null;
}

// Orphanage food and street food are always counted apart.
function categoryOf(coordinatorType) {
  if (coordinatorType === "orphanage") return "orphanage";
  if (coordinatorType === "outreach") return "street";
  return "unclassified";
}

// About how many people a street group fed, or null for anyone else.
function peopleServedOf(delivery) {
  if (categoryOf(delivery.coordinatorType) !== "street") return null;
  return (delivery.distributions || []).reduce((sum, entry) => sum + (Number(entry.peopleServed) || 0), 0);
}

// The numbers for one delivery (works on a document or a lean object).
//   status: "not_delivered" | "awaiting" (nothing recorded yet) | "in_progress" | "complete" (nothing left)
function outcomeOf(delivery) {
  const delivered = delivery.deliveredQuantity;
  const recorded = Boolean(delivery.deliveredAt) && typeof delivered === "number";
  const parts = partsOf(delivery.quantities);
  const remaining = recorded ? remainingOf(delivered, parts) : null;
  const confirmed = Boolean(delivery.confirmation);

  let status = "not_delivered";
  if (recorded) {
    if (remaining === 0) status = "complete";
    else if (confirmed || OUTCOME_PARTS.some((part) => parts[part] > 0)) status = "in_progress";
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
    received: confirmed ? delivery.confirmation.received : null,
    peopleServed: peopleServedOf(delivery),
    parts,
    remaining
  };
}

// ---------- Saving parts safely ----------
// Each save only goes through if the parts are still the ones that were checked. If someone else
// saved a moment earlier, it reads again and re-checks (up to 3 times). So two saves at the same
// moment can never use the same food twice.

// Matches a delivery only while its parts are exactly `parts` (a missing part counts as 0).
function samePartsFilter(parts) {
  return Object.fromEntries(
    OUTCOME_PARTS.map((part) => [`quantities.${part}`, parts[part] === 0 ? { $in: [0, null] } : parts[part]])
  );
}

// `nextOf(parts)` gives the new parts; `changes` names which parts to write.
// Returns { delivery } when saved, { remaining, problem } when the rule says no, or { busy: true }.
async function saveParts(delivery, changes, update, nextOf) {
  let current = delivery;
  for (let attempt = 0; attempt < 3 && current; attempt += 1) {
    const parts = partsOf(current.quantities);
    const next = nextOf(parts);
    const problem = balanceProblem(current.deliveredQuantity, next);
    if (problem) return { remaining: remainingOf(current.deliveredQuantity, parts), problem };

    const $set = { ...update.$set };
    for (const part of Object.keys(changes)) $set[`quantities.${part}`] = next[part];
    const saved = await Delivery.findOneAndUpdate(
      { _id: current._id, deliveredAt: { $ne: null }, ...samePartsFilter(parts) },
      { ...update, $set },
      { new: true, runValidators: true }
    );
    if (saved) return { delivery: saved };
    current = await Delivery.findById(current._id);
  }
  return { busy: true };
}

// Adds amounts to parts, e.g. { distributed: 8 }. `update` (e.g. a $push) is saved in the same step.
// Returns { delivery }, { remaining } when it doesn't fit, or { busy: true }.
async function addToParts(delivery, amounts, update = {}) {
  const { problem, ...result } = await saveParts(delivery, amounts, update, (parts) => {
    const next = { ...parts };
    for (const [part, amount] of Object.entries(amounts)) next[part] = roundAmount(next[part] + amount);
    return next;
  });
  return result;
}

// Sets parts to exact amounts, e.g. a correction { accepted: 14, disputed: 1 }.
// Returns { delivery }, { remaining, problem } when it doesn't fit, or { busy: true }.
function setParts(delivery, changes, update = {}) {
  return saveParts(delivery, changes, update, (parts) => ({ ...parts, ...changes }));
}

// Saves one entry (a distribution, disposal or shortage): adds its quantity to `part`, pushes the
// entry onto `list`, and logs it, all in one safe save.
function recordEntry(delivery, { part, list, logType }, entry, actor) {
  const at = new Date();
  const { quantity } = entry;
  return addToParts(delivery, { [part]: quantity }, {
    $push: {
      [list]: { ...entry, by: actor._id, at },
      outcomeLog: { type: logType, actor: actor._id, quantity, parts: { [part]: quantity }, note: entry.note, at }
    }
  });
}

// ---------- 1. Orphanage confirms what arrived ----------

// The amounts on the confirm form, with their labels for error messages.
const ARRIVAL_AMOUNTS = [
  ["received", "How much arrived"],
  ["accepted", "Accepted"],
  ["rejectedUnsafe", "Rejected as unsafe"],
  ["disputed", "Disputed"]
];

// Checks the confirm form.
//   body: { received, accepted, rejectedUnsafe, safetyReason, disputed, disputeReason, disputeDetails, note }
// Only `received` is required. Arrived but not decided = remaining. Didn't arrive = shortage.
// Returns { error } or { arrival }.
function readArrival(body, { delivered, unit }) {
  const input = bodyOf(body);
  const amount = (value) => amountText(value, unit);

  const numbers = {};
  for (const [field, label] of ARRIVAL_AMOUNTS) {
    const value = input[field];
    if (isBlank(value)) {
      if (field === "received") return { error: "Enter how much arrived." };
      numbers[field] = 0;
      continue;
    }
    if (!isNumber(value) || value < 0) return { error: `${label} must be a number of 0 or more.` };
    const problem = wholeNumberProblem(value, label, unit);
    if (problem) return { error: problem };
    numbers[field] = roundAmount(value);
  }

  const { received, accepted, rejectedUnsafe, disputed } = numbers;
  if (received > roundAmount(delivered)) {
    return { error: `How much arrived can't be more than the ${amount(delivered)} delivered.` };
  }
  const decided = roundAmount(accepted + rejectedUnsafe + disputed);
  if (decided > received) {
    return { error: `Accepted, rejected and disputed add up to ${amount(decided)}, which is more than the ${amount(received)} that arrived.` };
  }

  const safetyReason = textOf(input.safetyReason);
  if (rejectedUnsafe > 0 && !safetyReason) return { error: "Say why the food was rejected as unsafe." };
  if (safetyReason.length > 300) return { error: "Keep the safety reason to 300 characters." };

  const disputeDetails = textOf(input.disputeDetails);
  if (disputed > 0) {
    if (!DISPUTE_REASONS.includes(input.disputeReason)) return { error: "Choose a reason for the dispute." };
    if (!disputeDetails) return { error: "Describe what is disputed." };
    if (disputeDetails.length > 1000) return { error: "Keep the dispute details to 1000 characters." };
  }

  const note = textOf(input.note);
  if (note.length > 500) return { error: "Keep the note to 500 characters." };

  const parts = { shortage: roundAmount(delivered - received), accepted, rejectedUnsafe, disputed };
  const problem = balanceProblem(delivered, parts);
  if (problem) return { error: problem };

  return {
    arrival: {
      received,
      parts,
      // A reason is kept only when there is an amount it explains.
      safetyReason: rejectedUnsafe > 0 ? safetyReason : null,
      disputeReason: disputed > 0 ? input.disputeReason : null,
      disputeDetails: disputed > 0 ? disputeDetails : null,
      note: note || null
    }
  };
}

// Saves the confirmation, once. It only saves while nothing has been recorded yet, so the parts it
// sets can never go over what was delivered. Also fills the older `receipt` and `acceptanceStatus`
// fields that other pages still read.
// Returns the updated delivery, or null if it was already confirmed.
async function confirmArrival(delivery, arrival, actor) {
  const at = new Date();
  const { received, parts } = arrival;
  const $set = {
    confirmation: {
      received,
      safetyReason: arrival.safetyReason,
      disputeReason: arrival.disputeReason,
      disputeDetails: arrival.disputeDetails,
      note: arrival.note,
      by: actor._id,
      at
    },
    receipt: {
      receivedQuantity: received,
      unit: delivery.unit,
      receiverName: String(actor.name || "Coordinator").slice(0, 100),
      receivedAt: delivery.deliveredAt,
      notes: arrival.note || "",
      recordedAt: at
    },
    acceptanceStatus: parts.disputed > 0 ? "disputed" : "accepted"
  };
  for (const [part, value] of Object.entries(parts)) $set[`quantities.${part}`] = value;

  const $push = { outcomeLog: { type: "confirmed", actor: actor._id, quantity: received, parts, note: arrival.note, at } };
  // A disputed amount also opens a dispute for admins to review.
  if (parts.disputed > 0) $push.disputes = { reason: arrival.disputeReason, description: arrival.disputeDetails };

  return Delivery.findOneAndUpdate(
    { _id: delivery._id, deliveredAt: { $ne: null }, confirmation: null, receipt: null, ...samePartsFilter(partsOf({})) },
    { $set, $push },
    { new: true, runValidators: true }
  );
}

// ---------- 2. Street group records a distribution ----------

// Only totals: never a name, phone number, account or photo of the people served.
const DISTRIBUTION_FIELDS = ["quantity", "peopleServed", "area", "distributedOn"];
const MAX_PEOPLE = 10000;
// A phone number (9+ digits, maybe with spaces or dashes) or an email address.
const CONTACT_DETAILS = /(?:\d[\s-]?){9,}|\S+@\S+\.\S+/;

// Checks one distribution.
//   body: { quantity, peopleServed, area, distributedOn }   distributedOn: "YYYY-MM-DD", today if left out
// Returns { error } or { distribution }.
function readDistribution(body, { unit, deliveredAt, now = new Date() }) {
  const input = bodyOf(body);
  const extra = extraField(input, DISTRIBUTION_FIELDS);
  if (extra) {
    return { error: `Only totals are recorded: "${extra}" can't be sent. Leave out names, phone numbers, accounts and photos.` };
  }

  const amount = readAmount(input.quantity, "How much you handed out", unit);
  if (amount.error) return amount;

  const { peopleServed } = input;
  if (isBlank(peopleServed)) return { error: "Enter about how many people you gave food to." };
  if (!Number.isInteger(peopleServed) || peopleServed < 1 || peopleServed > MAX_PEOPLE) {
    return { error: `About how many people must be a whole number from 1 to ${MAX_PEOPLE.toLocaleString("en-US")}.` };
  }

  const area = textOf(input.area);
  if (!area) return { error: "Enter the area where you handed it out." };
  if (area.length > 100) return { error: "Keep the area to 100 characters." };
  if (CONTACT_DETAILS.test(area)) {
    return { error: "Leave phone numbers and email addresses out of the area: only totals are recorded." };
  }

  const today = todayInDhaka(now);
  const distributedOn = isBlank(input.distributedOn) ? today : input.distributedOn;
  if (!isValidDateString(distributedOn)) return { error: "The date must be a real day, written YYYY-MM-DD." };
  if (distributedOn > today) return { error: "The date can't be in the future." };
  const deliveredOn = dhakaDateOf(deliveredAt);
  if (distributedOn < deliveredOn) {
    return { error: `The date can't be before the food was delivered on ${dayText(deliveredOn)}.` };
  }

  return { distribution: { quantity: amount.quantity, peopleServed, area, distributedOn } };
}

const recordDistribution = (delivery, distribution, actor) =>
  recordEntry(delivery, { part: "distributed", list: "distributions", logType: "distributed" }, distribution, actor);

// ---------- 3. Lost food: disposal and shortage ----------

const LOST_FOOD_FIELDS = ["quantity", "reason", "note"];
const onlyLostFoodFields = (input) => {
  const extra = extraField(input, LOST_FOOD_FIELDS);
  return extra ? `Only the amount, reason and note are recorded: "${extra}" can't be sent.` : null;
};

// Food thrown away from what is remaining.
//   body: { quantity, reason, note }   reason: spoiled | unsafe | expired | other
function readDisposal(body, { unit }) {
  const input = bodyOf(body);
  const extra = onlyLostFoodFields(input);
  if (extra) return { error: extra };

  const amount = readAmount(input.quantity, "How much was thrown away", unit);
  if (amount.error) return amount;
  if (!DISPOSAL_REASONS.includes(input.reason)) {
    return { error: "Choose why the food was thrown away: spoiled, unsafe, expired or other." };
  }
  const note = textOf(input.note);
  if (note.length > 500) return { error: "Keep the note to 500 characters." };
  return { disposal: { quantity: amount.quantity, reason: input.reason, note: note || null } };
}

// Food found missing after delivery, with the reason (free text).
//   body: { quantity, reason, note }
function readShortage(body, { unit }) {
  const input = bodyOf(body);
  const extra = onlyLostFoodFields(input);
  if (extra) return { error: extra };

  const amount = readAmount(input.quantity, "How much was found missing", unit);
  if (amount.error) return amount;
  const reason = textOf(input.reason);
  if (!reason) return { error: "Say why this shortage was found." };
  if (reason.length > 300) return { error: "Keep the shortage reason to 300 characters." };
  const note = textOf(input.note);
  if (note.length > 500) return { error: "Keep the note to 500 characters." };
  return { shortage: { quantity: amount.quantity, reason, note: note || null } };
}

const recordDisposal = (delivery, disposal, actor) =>
  recordEntry(delivery, { part: "disposed", list: "disposals", logType: "disposed" }, disposal, actor);

const recordShortage = (delivery, shortage, actor) =>
  recordEntry(delivery, { part: "shortage", list: "shortages", logType: "shortage" }, shortage, actor);

// ---------- Starting an outcome when a pickup is delivered ----------

// One delivery record per pickup. The unique index on Delivery.pickup stops a second one in a race.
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

// The food post and its donor, through the pickup's reservation. Old pickups have neither.
async function foodSourceOf(pickup) {
  const reservationId = idOf(pickup.reservation);
  if (!reservationId) return { donor: null, listing: null };
  const reservation = await Reservation.findById(reservationId).select("listing").lean();
  if (!reservation) return { donor: null, listing: null };
  const listing = await FoodListing.findById(reservation.listing).select("donor").lean();
  return { donor: listing ? listing.donor : null, listing: reservation.listing };
}

// Fills the delivery record from the pickup, the first time only. Calling it again changes nothing.
async function recordDeliveredOutcome(pickup) {
  if (!pickup || pickup.status !== "delivered") return null;
  const delivery = await ensureDelivery(pickup._id);
  if (delivery.deliveredAt) return delivery;

  const coordinatorId = idOf(pickup.coordinator);
  const [coordinator, source] = await Promise.all([
    coordinatorId ? User.findById(coordinatorId).select("coordinatorType").lean() : null,
    foodSourceOf(pickup)
  ]);
  // Who pressed "delivered", and when.
  const deliveredEvent = [...(pickup.activity || [])].reverse()
    .find((event) => event.type === "status_changed" && event.toStatus === "delivered");
  const deliveredAt = pickup.deliveredAt || (deliveredEvent && deliveredEvent.at) || new Date();

  // `deliveredAt: null` in the filter: if another request filled it first, this changes nothing.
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

// ---------- What the API sends back ----------

// Only names are shared, never emails or phone numbers.
const person = (user) => (user && user.name !== undefined ? { _id: user._id, name: user.name } : null);

// Only the parts that changed: { accepted: 15, disputed: 3 }.
const changedParts = (parts) => Object.fromEntries(Object.entries(partsOf(parts)).filter(([, amount]) => amount > 0));

const lostFoodView = (entry) => ({
  _id: entry._id,
  quantity: entry.quantity,
  reason: entry.reason,
  note: entry.note || null,
  by: person(entry.by),
  at: entry.at
});

const byTime = (a, b) => a.at - b.at;

// One outcome for the API: the numbers, names, confirmation, entries and log.
async function outcomeView(delivery) {
  await delivery.populate([
    { path: "coordinator", select: "name" },
    { path: "donor", select: "name" },
    { path: "confirmation.by", select: "name" },
    { path: "distributions.by", select: "name" },
    { path: "shortages.by", select: "name" },
    { path: "disposals.by", select: "name" },
    { path: "outcomeLog.actor", select: "name role" }
  ]);
  const { confirmation } = delivery;
  return {
    _id: delivery._id,
    pickup: idOf(delivery.pickup),
    ...outcomeOf(delivery),
    coordinator: person(delivery.coordinator),
    donor: person(delivery.donor),
    confirmation: confirmation
      ? {
          received: confirmation.received,
          safetyReason: confirmation.safetyReason || null,
          disputeReason: confirmation.disputeReason || null,
          disputeDetails: confirmation.disputeDetails || null,
          note: confirmation.note || null,
          by: person(confirmation.by),
          at: confirmation.at
        }
      : null,
    // Oldest first, by the day it was handed out.
    distributions: [...(delivery.distributions || [])]
      .sort((a, b) => a.distributedOn.localeCompare(b.distributedOn) || byTime(a, b))
      .map((entry) => ({
        _id: entry._id,
        quantity: entry.quantity,
        peopleServed: entry.peopleServed,
        area: entry.area,
        distributedOn: entry.distributedOn,
        by: person(entry.by),
        at: entry.at
      })),
    shortages: [...(delivery.shortages || [])].sort(byTime).map(lostFoodView),
    disposals: [...(delivery.disposals || [])].sort(byTime).map(lostFoodView),
    log: (delivery.outcomeLog || []).map((event) => ({
      type: event.type,
      quantity: event.quantity,
      parts: event.parts ? changedParts(event.parts) : null,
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
  readArrival,
  confirmArrival,
  readDistribution,
  addToParts,
  setParts,
  recordDistribution,
  readDisposal,
  recordDisposal,
  readShortage,
  recordShortage,
  ensureDelivery,
  foodSourceOf,
  recordDeliveredOutcome,
  outcomeView
};
