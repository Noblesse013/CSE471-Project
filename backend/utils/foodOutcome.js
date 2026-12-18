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
//   await foodOutcome.addToParts(delivery, { distributed: 8 }, { $push: ... });  // checks the rule as it saves
const Delivery = require("../models/Delivery");
const FoodListing = require("../models/FoodListing");
const Reservation = require("../models/Reservation");
const User = require("../models/User");
const { CONTINUOUS_UNITS, amountText } = require("./units");
const { isValidDateString, todayInDhaka, dhakaDateOf } = require("./availability");

const { OUTCOME_PARTS, DISPUTE_REASONS, DISPOSAL_REASONS } = Delivery;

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

// About how many people the street distributions reached, or null when the food didn't go to a
// street outreach group.
function peopleServedOf(delivery) {
  if (categoryOf(delivery.coordinatorType) !== "street") return null;
  return (delivery.distributions || []).reduce((sum, entry) => sum + (Number(entry.peopleServed) || 0), 0);
}

// The numbers for one delivery, for pickup pages, the history and the event reports (#100).
// Works on a document or a plain (lean) object.
//   status: "not_delivered" (no outcome yet), "awaiting" (nothing recorded after delivery),
//           "in_progress" (some recorded), "complete" (every bit of the food is accounted for)
//   received: what the orphanage confirmed arrived (null until it confirms)
//   peopleServed: about how many people a street outreach group handed food to (null for others)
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

const textOf = (value) => (typeof value === "string" ? value.trim() : "");

// The amounts an orphanage confirms, with the words its form uses.
const ARRIVAL_AMOUNTS = [
  ["received", "How much arrived"],
  ["accepted", "Accepted"],
  ["rejectedUnsafe", "Rejected as unsafe"],
  ["disputed", "Disputed"]
];

// #99 Checks what the orphanage says arrived, against the delivered amount and the one rule.
//   body: { received, accepted, rejectedUnsafe, safetyReason, disputed, disputeReason, disputeDetails, note }
// `received` is required; the other amounts are 0 when left out. Whatever arrived but isn't
// accepted, rejected or disputed stays as remaining (partial acceptance), and what didn't arrive is
// the shortage. Returns { error } with a message for the screen, or { arrival } ready to save.
function readArrival(body, { delivered, unit }) {
  const input = body && typeof body === "object" ? body : {};
  const amount = (value) => amountText(value, unit);
  const numbers = {};
  for (const [field, label] of ARRIVAL_AMOUNTS) {
    const value = input[field];
    if (value === undefined || value === null || value === "") {
      if (field === "received") return { error: "Enter how much arrived." };
      numbers[field] = 0;
      continue;
    }
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      return { error: `${label} must be a number of 0 or more.` };
    }
    if (!CONTINUOUS_UNITS.includes(unit) && !Number.isInteger(value)) {
      return { error: `${label} must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.` };
    }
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
      // A reason is kept only with an amount it explains.
      safetyReason: rejectedUnsafe > 0 ? safetyReason : null,
      disputeReason: disputed > 0 ? input.disputeReason : null,
      disputeDetails: disputed > 0 ? disputeDetails : null,
      note: note || null
    }
  };
}

// #99 Saves the orphanage's confirmation, once (a conditional update, so two requests can't both
// save). Confirming is the first change to an orphanage's outcome, so the parts are set, not added.
// The Assignment 03 receipt and acceptance status are filled too, so its API and the event report
// (#100) keep working; the exact amounts are in `quantities` (read them with outcomeOf()).
// Saves only while no part has been recorded yet, so the parts it sets can never add up to more
// than was delivered (a correction or move approved first would otherwise be added on top).
// Returns the updated record, or null when it was already confirmed, has a receipt, or already has
// recorded parts.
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
  // A disputed amount also opens an Assignment 03 dispute, where admins already review them.
  if (parts.disputed > 0) $push.disputes = { reason: arrival.disputeReason, description: arrival.disputeDetails };

  return Delivery.findOneAndUpdate(
    { _id: delivery._id, deliveredAt: { $ne: null }, confirmation: null, receipt: null, ...samePartsFilter(partsOf({})) },
    { $set, $push },
    { new: true, runValidators: true }
  );
}

// The only things a street distribution records (#99: totals, never who was served).
const DISTRIBUTION_FIELDS = ["quantity", "peopleServed", "area", "distributedOn"];
const MAX_PEOPLE = 10000;
// A phone number (9 or more digits, maybe split by spaces or dashes) or an email address.
const CONTACT_DETAILS = /(?:\d[\s-]?){9,}|\S+@\S+\.\S+/;

// "2026-12-12" -> "12 Dec 2026"
const dayText = (day) => new Date(`${day}T00:00:00+06:00`)
  .toLocaleDateString("en-GB", { timeZone: "Asia/Dhaka", day: "numeric", month: "short", year: "numeric" });

// #99 Checks one street distribution that an outreach group records. Only totals are taken: any
// other field (a name, a phone number, a photo…) is refused, not quietly dropped, and so are contact
// details typed into the area. Whether the amount still fits is checked as it is saved (addToParts),
// because another entry may be saved at the same moment.
//   body: { quantity, peopleServed, area, distributedOn }   distributedOn: "YYYY-MM-DD" (Dhaka), today if left out
// Returns { error } with a message for the screen, or { distribution } ready to save.
function readDistribution(body, { unit, deliveredAt, now = new Date() }) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const extra = Object.keys(input).find((field) => !DISTRIBUTION_FIELDS.includes(field));
  if (extra) {
    return { error: `Only totals are recorded: "${extra}" can't be sent. Leave out names, phone numbers, accounts and photos.` };
  }

  const { quantity, peopleServed } = input;
  if (quantity === undefined || quantity === null || quantity === "") return { error: "Enter how much you handed out." };
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
    return { error: "How much you handed out must be a number more than 0." };
  }
  if (!CONTINUOUS_UNITS.includes(unit) && !Number.isInteger(quantity)) {
    return { error: `How much you handed out must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.` };
  }
  if (peopleServed === undefined || peopleServed === null || peopleServed === "") {
    return { error: "Enter about how many people you gave food to." };
  }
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
  const day = input.distributedOn;
  const distributedOn = day === undefined || day === null || day === "" ? today : day;
  if (!isValidDateString(distributedOn)) return { error: "The date must be a real day, written YYYY-MM-DD." };
  if (distributedOn > today) return { error: "The date can't be in the future." };
  const deliveredOn = dhakaDateOf(deliveredAt);
  if (distributedOn < deliveredOn) {
    return { error: `The date can't be before the food was delivered on ${dayText(deliveredOn)}.` };
  }

  return { distribution: { quantity: roundAmount(quantity), peopleServed, area, distributedOn } };
}

// Matches a delivery only while its parts are exactly the ones that were checked. A part an older
// record never stored counts as 0, as everywhere else.
function samePartsFilter(parts) {
  return Object.fromEntries(
    OUTCOME_PARTS.map((part) => [`quantities.${part}`, parts[part] === 0 ? { $in: [0, null] } : parts[part]])
  );
}

// #99 Adds amounts to an outcome's parts, e.g. { distributed: 8 }, and keeps the one rule. The rest
// of the entry (`update`, e.g. its $push) is saved in the same step. The update is conditional: it
// saves only if the parts are still the ones that were checked. If another entry was saved a moment
// earlier, it reads the new amounts and checks again (up to 3 times), so two entries at the same
// moment can never both use the same food.
// Returns { delivery } when saved, { remaining } when the amounts don't fit, or { busy: true }.
async function addToParts(delivery, amounts, update = {}) {
  let current = delivery;
  for (let attempt = 0; attempt < 3 && current; attempt += 1) {
    const parts = partsOf(current.quantities);
    const next = { ...parts };
    for (const [part, amount] of Object.entries(amounts)) next[part] = roundAmount(next[part] + amount);
    if (balanceProblem(current.deliveredQuantity, next)) {
      return { remaining: remainingOf(current.deliveredQuantity, parts) };
    }

    const $set = { ...update.$set };
    for (const part of Object.keys(amounts)) $set[`quantities.${part}`] = next[part];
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

// #99 Sets parts to exact amounts, e.g. a correction { accepted: 14, disputed: 1 }. The update is
// conditional in the same way as addToParts(): it saves only while the parts are still the ones that
// were checked, so an approval can't overwrite a disposal or distribution recorded in between.
// Returns { delivery }, { remaining } when the amounts don't fit, { problem } when the rule says no,
// or { busy: true } when the record changed three times in a row.
async function setParts(delivery, changes, update = {}) {
  let current = delivery;
  for (let attempt = 0; attempt < 3 && current; attempt += 1) {
    const parts = partsOf(current.quantities);
    const next = { ...parts, ...changes };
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

// #99 Saves one street distribution: its totals, the amount added to `distributed`, and a log
// entry, all in one conditional update (addToParts).
function recordDistribution(delivery, distribution, actor) {
  const at = new Date();
  const { quantity } = distribution;
  return addToParts(delivery, { distributed: quantity }, {
    $push: {
      distributions: { ...distribution, by: actor._id, at },
      outcomeLog: { type: "distributed", actor: actor._id, quantity, parts: { distributed: quantity }, at }
    }
  });
}

// The fields a disposal or a later shortage accepts. Anything else is refused, like distributions.
const DISPOSAL_FIELDS = ["quantity", "reason", "note"];
const SHORTAGE_FIELDS = ["quantity", "reason", "note"];

// The amount of a lost-food entry, checked against the unit. Returns { error } or { quantity }.
function readLostAmount(input, unit, action) {
  const { quantity } = input;
  if (quantity === undefined || quantity === null || quantity === "") return { error: `Enter how much ${action}.` };
  if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) {
    return { error: `How much ${action} must be a number more than 0.` };
  }
  if (!CONTINUOUS_UNITS.includes(unit) && !Number.isInteger(quantity)) {
    return { error: `How much ${action} must be a whole number for '${unit}'. Only ${CONTINUOUS_UNITS.join(", ")} can have decimals.` };
  }
  return { quantity: roundAmount(quantity) };
}

// #99 Checks one disposal (Round 4). Disposal is always taken from what is still remaining: the
// atomic addToParts() makes that true even when two requests arrive together.
//   body: { quantity, reason, note }
function readDisposal(body, { unit }) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const extra = Object.keys(input).find((field) => !DISPOSAL_FIELDS.includes(field));
  if (extra) return { error: `Only the amount, reason and note are recorded: "${extra}" can't be sent.` };

  const read = readLostAmount(input, unit, "was thrown away");
  if (read.error) return read;
  if (!DISPOSAL_REASONS.includes(input.reason)) {
    return { error: "Choose why the food was thrown away: spoiled, unsafe, expired or other." };
  }
  const note = textOf(input.note);
  if (note.length > 500) return { error: "Keep the note to 500 characters." };
  return { disposal: { quantity: read.quantity, reason: input.reason, note: note || null } };
}

// #99 Checks a shortage found after delivery (Round 4), with the reason it was found late.
//   body: { quantity, reason, note }
function readShortage(body, { unit }) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? body : {};
  const extra = Object.keys(input).find((field) => !SHORTAGE_FIELDS.includes(field));
  if (extra) return { error: `Only the amount, reason and note are recorded: "${extra}" can't be sent.` };

  const read = readLostAmount(input, unit, "was found missing");
  if (read.error) return read;
  const reason = textOf(input.reason);
  if (!reason) return { error: "Say why this shortage was found." };
  if (reason.length > 300) return { error: "Keep the shortage reason to 300 characters." };
  const note = textOf(input.note);
  if (note.length > 500) return { error: "Keep the note to 500 characters." };
  return { shortage: { quantity: read.quantity, reason, note: note || null } };
}

// #99 Saves one disposal: the amount added to `disposed`, the entry itself and a log line, all in
// one conditional update. The balance rule keeps it inside what is still remaining.
function recordDisposal(delivery, disposal, actor) {
  const at = new Date();
  const { quantity, reason, note } = disposal;
  return addToParts(delivery, { disposed: quantity }, {
    $push: {
      disposals: { quantity, reason, note, by: actor._id, at },
      outcomeLog: { type: "disposed", actor: actor._id, quantity, parts: { disposed: quantity }, note, at }
    }
  });
}

// #99 Saves a shortage found after delivery, the same way as a disposal.
function recordShortage(delivery, shortage, actor) {
  const at = new Date();
  const { quantity, reason, note } = shortage;
  return addToParts(delivery, { shortage: quantity }, {
    $push: {
      shortages: { quantity, reason, note, by: actor._id, at },
      outcomeLog: { type: "shortage", actor: actor._id, quantity, parts: { shortage: quantity }, note, at }
    }
  });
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

// Only the parts an event changed: { accepted: 15, disputed: 3 }.
const changedParts = (parts) => Object.fromEntries(Object.entries(partsOf(parts)).filter(([, amount]) => amount > 0));

// The API view of one outcome: the numbers, the names a screen shows, what the orphanage
// confirmed, what an outreach group handed out, and the outcome's own log. Only names are shared,
// never emails or phone numbers.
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
      .sort((a, b) => a.distributedOn.localeCompare(b.distributedOn) || a.at - b.at)
      .map((entry) => ({
        _id: entry._id,
        quantity: entry.quantity,
        peopleServed: entry.peopleServed,
        area: entry.area,
        distributedOn: entry.distributedOn,
        by: person(entry.by),
        at: entry.at
      })),
    shortages: [...(delivery.shortages || [])]
      .sort((a, b) => a.at - b.at)
      .map((entry) => ({
        _id: entry._id,
        quantity: entry.quantity,
        reason: entry.reason,
        note: entry.note || null,
        by: person(entry.by),
        at: entry.at
      })),
    disposals: [...(delivery.disposals || [])]
      .sort((a, b) => a.at - b.at)
      .map((entry) => ({
        _id: entry._id,
        quantity: entry.quantity,
        reason: entry.reason,
        note: entry.note || null,
        by: person(entry.by),
        at: entry.at
      })),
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
