// Food outcomes (#99): what happened to food after it was delivered.
// Round 1: read one delivered pickup's outcome. The rule and the record live in utils/foodOutcome.js.
const mongoose = require("mongoose");
const Pickup = require("../models/Pickup");
const Delivery = require("../models/Delivery");
const { ApiError } = require("../utils/apiResponse");
const { FOOD_POSTER_ROLES } = require("../middleware/foodAccess");
const foodOutcome = require("../utils/foodOutcome");

const sameId = (a, b) => Boolean(a) && Boolean(b) && String(a._id || a) === String(b._id || b);

// Who may see a pickup's outcome: an admin, the approved coordinator who received the food, and the
// donor (or host) whose food it was. A collector's job ends at delivery, so collectors don't.
async function canSeeOutcome(user, pickup, delivery) {
  if (user.role === "admin") return true;
  if (user.role === "coordinator") return user.status === "active" && sameId(pickup.coordinator, user._id);
  if (FOOD_POSTER_ROLES.includes(user.role)) {
    const donor = delivery && delivery.donor ? delivery.donor : (await foodOutcome.foodSourceOf(pickup)).donor;
    return sameId(donor, user._id);
  }
  return false;
}

// GET /api/pickups/:id/outcome
// Someone else's pickup answers 404, exactly like a missing one, so its existence isn't revealed.
// A pickup that isn't delivered yet has no outcome (409). A pickup delivered before #99 gets its
// record filled the first time it is read.
async function getPickupOutcome(req, res) {
  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const pickup = await Pickup.findById(req.params.id);
  const existing = pickup ? await Delivery.findOne({ pickup: pickup._id }) : null;
  if (!pickup || !(await canSeeOutcome(req.user, pickup, existing))) {
    throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");
  }
  if (pickup.status !== "delivered") {
    throw new ApiError(409, "NOT_DELIVERED_YET", "This food hasn't been delivered yet, so it has no outcome.");
  }

  const delivery = existing && existing.deliveredAt ? existing : await foodOutcome.recordDeliveredOutcome(pickup);
  res.json({ success: true, data: await foodOutcome.outcomeView(delivery) });
}

module.exports = { getPickupOutcome };
