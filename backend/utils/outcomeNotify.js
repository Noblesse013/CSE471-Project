// #99 Messages about what happened to delivered food, sent through notify(): the bell in the app,
// plus Telegram when the receiver linked a chat and turned reminders on (#86, #87). Best-effort,
// like the pickup messages: a failure is logged and never undoes the action.
const { notify } = require("./notify");
const { amountText } = require("./units");
const { outcomeOf, partsOf } = require("./foodOutcome");

// 'Hope Orphanage confirmed your "Chicken biryani": accepted 15 of 20 kg, 3 kg disputed, 2 kg didn't arrive.'
function arrivalMessage(delivery, coordinatorName) {
  const { delivered, unit, parts, remaining } = outcomeOf(delivery);
  const amount = (value) => amountText(value, unit);
  const pieces = [
    parts.accepted === delivered ? `accepted all ${amount(delivered)}` : `accepted ${parts.accepted} of ${amount(delivered)}`
  ];
  if (parts.disputed > 0) pieces.push(`${amount(parts.disputed)} disputed`);
  if (parts.rejectedUnsafe > 0) pieces.push(`${amount(parts.rejectedUnsafe)} rejected as unsafe`);
  if (parts.shortage > 0) pieces.push(`${amount(parts.shortage)} didn't arrive`);
  if (remaining > 0) pieces.push(`${amount(remaining)} not decided yet`);
  return `${coordinatorName} confirmed your "${delivery.foodName}": ${pieces.join(", ")}.`;
}

const peopleText = (count) => `about ${count} ${count === 1 ? "person" : "people"}`;

// 'Street Meals handed out 8 kg of your "Chicken biryani" to about 40 people in Kamalapur.' After the
// first entry the totals follow: ' So far 15 of 20 kg, to about 70 people in total.'
// `delivery` is the record after this entry was saved.
function distributionMessage(delivery, distribution, coordinatorName) {
  const { delivered, unit, parts, peopleServed } = outcomeOf(delivery);
  const amount = (value) => amountText(value, unit);
  const entry = `${coordinatorName} handed out ${amount(distribution.quantity)} of your "${delivery.foodName}" `
    + `to ${peopleText(distribution.peopleServed)} in ${distribution.area}.`;
  if (parts.distributed <= distribution.quantity) return entry;
  const total = parts.distributed === delivered ? `That's all ${amount(delivered)}` : `So far ${parts.distributed} of ${amount(delivered)}`;
  return `${entry} ${total}, to ${peopleText(peopleServed)} in total.`;
}

// Tells the donor (or host) whose food it was; old Assignment 03 pickups have no donor. The
// message is written inside the try, so not even a bad record can undo the action.
async function tellDonor(delivery, writeMessage) {
  const donor = delivery.donor && delivery.donor._id ? delivery.donor._id : delivery.donor;
  if (!donor) return;
  try {
    await notify(donor, writeMessage());
  } catch (error) {
    console.error("Couldn't send the food outcome notification:", error.message);
  }
}

// What the orphanage confirmed.
function notifyArrivalConfirmed(delivery, coordinator) {
  const name = (coordinator && coordinator.name) || "The orphanage";
  return tellDonor(delivery, () => arrivalMessage(delivery, name));
}

// What the outreach group handed out, with the totals so far.
function notifyDistribution(delivery, distribution, coordinator) {
  const name = (coordinator && coordinator.name) || "The outreach group";
  return tellDonor(delivery, () => distributionMessage(delivery, distribution, name));
}

// 'Hope Orphanage threw away 1.5 kg of your "Chicken biryani": spoiled.'
function disposalMessage(delivery, disposal, coordinatorName) {
  const amount = amountText(disposal.quantity, delivery.unit);
  return `${coordinatorName} threw away ${amount} of your "${delivery.foodName}": ${disposal.reason}.`;
}

// 'Hope Orphanage found 1 kg of your "Chicken biryani" missing: left behind at the kitchen.'
function shortageMessage(delivery, shortage, coordinatorName) {
  const amount = amountText(shortage.quantity, delivery.unit);
  return `${coordinatorName} found ${amount} of your "${delivery.foodName}" missing: ${shortage.reason}.`;
}

function notifyDisposal(delivery, disposal, coordinator) {
  const name = (coordinator && coordinator.name) || "The coordinator";
  return tellDonor(delivery, () => disposalMessage(delivery, disposal, name));
}

function notifyShortage(delivery, shortage, coordinator) {
  const name = (coordinator && coordinator.name) || "The coordinator";
  return tellDonor(delivery, () => shortageMessage(delivery, shortage, name));
}

// An admin's decision on a correction or a destination change (Round 6).

const PART_NAMES = {
  accepted: "accepted",
  distributed: "handed out",
  shortage: "didn't arrive",
  rejectedUnsafe: "rejected as unsafe",
  disputed: "disputed",
  disposed: "thrown away",
  redirected: "sent elsewhere"
};

const personId = (value) => (value && value._id ? value._id : value);
const personName = (value, fallback) => (value && value.name) || fallback;

// 'Ayesha Admin approved a correction to "Chicken biryani": accepted 3 kg, disputed 1 kg. Note: ...'
function decisionMessage(request, delivery, adminName) {
  const amount = (value) => amountText(value, delivery.unit);
  const note = (request.decision && request.decision.note) || "";
  if (request.type === "correction") {
    if (request.status === "rejected") {
      return `${adminName} rejected a correction to "${delivery.foodName}": ${note}`;
    }
    const parts = partsOf(request.parts);
    const changed = Object.keys(PART_NAMES)
      .filter((part) => parts[part] > 0)
      .map((part) => `${PART_NAMES[part]} ${amount(parts[part])}`);
    const what = changed.length > 0 ? changed.join(", ") : "the amounts were corrected";
    return `${adminName} approved a correction to "${delivery.foodName}": ${what}. Note: ${note}`;
  }
  const destination = personName(request.destinationCoordinator, "another coordinator");
  if (request.status === "rejected") {
    return `${adminName} rejected moving ${amount(request.quantity)} of "${delivery.foodName}" to ${destination}: ${note}`;
  }
  return `${adminName} approved moving ${amount(request.quantity)} of "${delivery.foodName}" to ${destination}. Note: ${note}`;
}

// 'Hope Orphanage is sending you 2 kg of "Chicken biryani". Note: ...'
function destinationMessage(request, delivery) {
  const origin = personName(delivery.coordinator, "The receiving organization");
  const note = (request.decision && request.decision.note) || "";
  return `${origin} is sending you ${amountText(request.quantity, delivery.unit)} of "${delivery.foodName}". Note: ${note}`;
}

// One best-effort message to a person; a failure only logs.
async function tellUser(userId, writeMessage) {
  if (!userId) return;
  try {
    await notify(userId, writeMessage());
  } catch (error) {
    console.error("Couldn't send the outcome request notification:", error.message);
  }
}

// The requester hears the decision; the donor hears it too when they are someone else.
async function notifyRequestDecision(request, delivery) {
  const adminName = personName(request.decision && request.decision.by, "An admin");
  const write = () => decisionMessage(request, delivery, adminName);
  const requester = personId(request.requestedBy);
  const donor = personId(delivery.donor);
  await tellUser(requester, write);
  if (donor && String(donor) !== String(requester)) await tellUser(donor, write);
}

// The new coordinator is told only when the move is approved.
function notifyDestination(request, delivery) {
  return tellUser(personId(request.destinationCoordinator), () => destinationMessage(request, delivery));
}

module.exports = {
  arrivalMessage,
  distributionMessage,
  disposalMessage,
  shortageMessage,
  decisionMessage,
  destinationMessage,
  notifyArrivalConfirmed,
  notifyDistribution,
  notifyDisposal,
  notifyShortage,
  notifyRequestDecision,
  notifyDestination
};
