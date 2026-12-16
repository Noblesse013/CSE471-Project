// #99 Messages about what happened to delivered food, sent through notify(): the bell in the app,
// plus Telegram when the receiver linked a chat and turned reminders on (#86, #87). Best-effort,
// like the pickup messages: a failure is logged and never undoes the action.
const { notify } = require("./notify");
const { amountText } = require("./units");
const { outcomeOf } = require("./foodOutcome");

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

// Tells the donor (or host) whose food it was what the orphanage confirmed.
async function notifyArrivalConfirmed(delivery, coordinator) {
  const donor = delivery.donor && delivery.donor._id ? delivery.donor._id : delivery.donor;
  if (!donor) return;
  try {
    await notify(donor, arrivalMessage(delivery, (coordinator && coordinator.name) || "The orphanage"));
  } catch (error) {
    console.error("Couldn't send the food outcome notification:", error.message);
  }
}

module.exports = { arrivalMessage, notifyArrivalConfirmed };
