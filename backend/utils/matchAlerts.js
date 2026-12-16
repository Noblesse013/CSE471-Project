// #87 Match alerts: when a donor posts food, tell each coordinator whose waiting request matches
// it. The matching rules are the SAME as #27 (utils/matching.js), so a coordinator is never told
// about food that couldn't be reserved for their request.
const FoodRequest = require("../models/FoodRequest");
const { checkMatch, stillNeeded } = require("./matching");
const { notify } = require("./notify");
const { amountText } = require("./units");

const dhakaTime = (date) => new Date(date).toLocaleString("en-GB", {
  timeZone: "Asia/Dhaka",
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true
});

// Best-effort: a failed alert never blocks the donor's post.
async function alertMatchingCoordinators(listing, { donorName = "A donor", now = new Date() } = {}) {
  const requests = await FoodRequest.find({
    status: { $in: FoodRequest.OPEN_STATUSES },
    deadline: { $gt: now }
  }).select("coordinator quantity unit reservedQuantity dietaryNeeds location deadline");

  const matchesByCoordinator = new Map();
  for (const request of requests) {
    if (stillNeeded(request) <= 0) continue;
    if (!checkMatch(listing, request, { now }).ok) continue;
    const key = String(request.coordinator);
    matchesByCoordinator.set(key, (matchesByCoordinator.get(key) || 0) + 1);
  }

  const food = `"${listing.title}" (${amountText(listing.quantity, listing.unit)})`;
  for (const [coordinator, count] of matchesByCoordinator) {
    const message = `New food matches ${count === 1 ? "your food request" : `${count} of your food requests`}: `
      + `${food} from ${donorName}, pickup until ${dhakaTime(listing.pickupEnd)}. Open Food requests to reserve it.`;
    try {
      await notify(coordinator, message);
    } catch (error) {
      console.error("Couldn't send a match alert:", error.message);
    }
  }

  return matchesByCoordinator.size;
}

module.exports = { alertMatchingCoordinators };
