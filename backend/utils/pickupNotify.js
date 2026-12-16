// #87 The pickup messages sent through notify(): the bell in the app plus Telegram when the
// receiver linked a chat and turned reminders on (#86). Every function here is best-effort:
// a Telegram failure is recorded by notify() and never blocks the pickup action.
const Collector = require("../models/Collector");
const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");
const { notify } = require("./notify");
const { amountText } = require("./units");

const PROBLEM_LABELS = Object.freeze({
  donor_unavailable: "donor not available",
  less_food: "less food than expected",
  unsafe_food: "food looks unsafe",
  vehicle_issue: "vehicle issue or accident",
  wrong_address: "wrong address or destination closed",
  other: "other problem"
});

// Problems the donor also hears about (the two that affect the food they gave).
const DONOR_PROBLEMS = ["donor_unavailable", "less_food"];

const STATUS_LABELS = Object.freeze({
  assigned: "assigned",
  collected: "collected",
  in_transit: "in transit",
  delivered: "delivered",
  cancelled: "cancelled"
});

const dhakaTime = (date) => new Date(date).toLocaleString("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true
});

const idOf = (value) => (value && value._id ? value._id : value);

function windowText(pickup) {
  if (pickup.pickupWindowStart && pickup.pickupWindowEnd) {
    return `${dhakaTime(pickup.pickupWindowStart)} to ${dhakaTime(pickup.pickupWindowEnd)}`;
  }
  if (pickup.pickupWindowEnd) return `by ${dhakaTime(pickup.pickupWindowEnd)}`;
  return dhakaTime(pickup.scheduledPickupTime);
}

// The first CLIENT_URL is the public app. Messages link to the page the receiver can actually open.
function appLink(path) {
  const base = (process.env.CLIENT_URL || "").split(",")[0].trim();
  return base ? `${base.replace(/\/$/, "")}${path}` : "";
}

const pickupLink = (pickup) => appLink(`/pickups/${pickup._id}`);
const collectorLink = () => appLink("/dashboard/collector");

// One failed message must not stop the others in the same event.
async function tell(userId, message) {
  if (!userId) return;
  try {
    await notify(userId, message);
  } catch (error) {
    console.error("Couldn't send pickup notification:", error.message);
  }
}

async function collectorRecord(pickup) {
  if (!pickup.collector) return null;
  if (pickup.collector.name !== undefined && pickup.collector.user !== undefined) return pickup.collector;
  return Collector.findById(idOf(pickup.collector)).select("name user");
}

async function previousCollectorRecord(previousCollectorId) {
  if (!previousCollectorId) return null;
  return Collector.findById(previousCollectorId).select("name user");
}

async function donorId(pickup) {
  if (!pickup.reservation) return null;
  const reservationId = idOf(pickup.reservation);
  const reservation = pickup.reservation.listing !== undefined
    ? pickup.reservation
    : await Reservation.findById(reservationId).select("listing");
  if (!reservation || !reservation.listing) return null;
  const listing = await FoodListing.findById(idOf(reservation.listing)).select("donor");
  return listing ? listing.donor : null;
}

// "Karim will pick up your 8 kg of Chicken biryani."
async function notifyAssignment(pickup, { reassigned = false, previousCollectorId = null } = {}) {
  const collector = await collectorRecord(pickup);
  if (!collector) return;
  const donor = await donorId(pickup);
  const amount = amountText(pickup.quantity, pickup.unit);

  await tell(
    collector.user,
    `${reassigned ? "You are now assigned" : "You are assigned"} to pick up ${amount} of `
    + `"${pickup.foodName}" from ${pickup.pickupLocation} for ${pickup.destination}. `
    + `Window: ${windowText(pickup)}.`
  );

  if (reassigned && previousCollectorId) {
    const previous = await previousCollectorRecord(previousCollectorId);
    if (previous && String(previous._id) !== String(collector._id)) {
      await tell(
        previous.user,
        `You were removed from the pickup for "${pickup.foodName}". ${collector.name} is now assigned.`
      );
    }
  }

  await tell(
    donor,
    reassigned
      ? `${collector.name} is now the collector for your "${pickup.foodName}" (${amount}). Window: ${windowText(pickup)}.`
      : `${collector.name} will pick up your "${pickup.foodName}" (${amount}). Window: ${windowText(pickup)}.`
  );
}

// Collected / in transit / delivered. The coordinator and the donor follow the pickup;
// whoever pressed the button is not told about their own action.
async function notifyStatusChange(pickup, { toStatus, actor = null } = {}) {
  const collector = await collectorRecord(pickup);
  const actorName = (actor && actor.name) || (collector && collector.name) || "The collector";
  const label = STATUS_LABELS[toStatus] || toStatus;
  const coordinator = idOf(pickup.coordinator);
  const donor = await donorId(pickup);
  const actorId = idOf(actor);

  if (coordinator && String(coordinator) !== String(actorId)) {
    await tell(coordinator, `${actorName} changed "${pickup.foodName}" to ${label}.`);
  }
  if (donor && String(donor) !== String(actorId)) {
    await tell(donor, `${actorName} updated the pickup for your "${pickup.foodName}": ${label}.`);
  }
}

// A new arrival time was reported; the status stays the same (#85).
async function notifyDelay(pickup, { reason, revisedArrivalTime, actor = null } = {}) {
  const collector = await collectorRecord(pickup);
  const actorName = (actor && actor.name) || (collector && collector.name) || "The collector";
  const coordinator = idOf(pickup.coordinator);
  const donor = await donorId(pickup);
  const when = revisedArrivalTime ? dhakaTime(revisedArrivalTime) : "a new time";
  const text = `${actorName} reported a delay for "${pickup.foodName}": ${reason}. New ETA: ${when}.`;

  await tell(coordinator, text);
  await tell(donor, text);
}

async function notifyCancellation(pickup, { reason, foodReturned = null, actor = null } = {}) {
  const collector = await collectorRecord(pickup);
  const donor = await donorId(pickup);
  const actorName = (actor && actor.name) || "A coordinator";
  const why = reason ? ` Reason: ${reason}.` : "";

  await tell(collector && collector.user, `The pickup for "${pickup.foodName}" was cancelled.${why}`);
  let donorText = `${actorName} cancelled the pickup for "${pickup.foodName}".${why}`;
  if (foodReturned === true) donorText += " The food is back on your post for others to reserve.";
  if (foodReturned === false) donorText += " The pickup window has ended, so the food was not returned.";
  await tell(donor, donorText);
}

// A collector reported a problem. The status does not change; the coordinator decides what to do.
async function notifyProblem(pickup, { type, note } = {}) {
  const collector = await collectorRecord(pickup);
  const name = (collector && collector.name) || "The collector";
  const label = PROBLEM_LABELS[type] || "a problem";
  const link = pickupLink(pickup);

  await tell(
    idOf(pickup.coordinator),
    `${name} reported "${label}" for "${pickup.foodName}": ${note}.`
    + (link ? ` Open the pickup: ${link}` : " Open the pickup to decide what to do.")
  );

  if (DONOR_PROBLEMS.includes(type)) {
    await tell(
      await donorId(pickup),
      `${name} reported "${label}" for your "${pickup.foodName}". The coordinator will follow up.`
    );
  }
}

// #87 The scheduled reminders. Each pickup is claimed for a kind before this is called, so a
// repeated cron run sends nothing new.
async function notifyReminder(pickup, kind) {
  const collector = await collectorRecord(pickup);
  const coordinator = idOf(pickup.coordinator);
  const donor = await donorId(pickup);
  const start = pickup.pickupWindowStart || pickup.scheduledPickupTime;
  const end = pickup.pickupWindowEnd || pickup.scheduledPickupTime;
  const link = pickupLink(pickup);
  const open = link ? ` Open: ${link}` : "";
  const collectorOpen = collectorLink() ? ` Open: ${collectorLink()}` : "";

  if (kind === "collector_window") {
    await tell(
      collector && collector.user,
      `Reminder: "${pickup.foodName}" can be picked up in 15 minutes (window starts ${dhakaTime(start)}).`
      + collectorOpen
    );
    return;
  }

  if (kind === "not_collected") {
    const name = (collector && collector.name) || "The collector";
    await tell(
      collector && collector.user,
      `Reminder: "${pickup.foodName}" has not been collected yet. The pickup window ends ${dhakaTime(end)}.`
      + collectorOpen
    );
    await tell(
      coordinator,
      `${name} has not collected "${pickup.foodName}" yet. The pickup window ends ${dhakaTime(end)}.${open}`
    );
    return;
  }

  if (kind === "unassigned") {
    await tell(
      coordinator,
      `"${pickup.foodName}" still has no collector and its pickup window starts ${dhakaTime(start)}. `
      + `Assign a collector now.${open}`
    );
    return;
  }

  if (kind === "late") {
    await tell(
      coordinator,
      `"${pickup.foodName}" is late: the pickup window ended ${dhakaTime(end)} and it has not been collected.${open}`
    );
    await tell(donor, `The pickup for your "${pickup.foodName}" is late. It has not been collected yet.`);
  }
}

module.exports = {
  STATUS_LABELS,
  dhakaTime,
  windowText,
  pickupLink,
  PROBLEM_LABELS,
  DONOR_PROBLEMS,
  notifyAssignment,
  notifyStatusChange,
  notifyDelay,
  notifyCancellation,
  notifyProblem,
  notifyReminder
};
