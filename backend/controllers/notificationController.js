const Pickup = require("../models/Pickup");
const { ApiError } = require("../utils/apiResponse");

const TYPES = ["assignment", "reminder", "delay", "cancellation"];

// API 6 - GET /api/notifications/preview?pickupId=...&type=assignment
// Only builds the message text. Nothing is sent.
async function previewNotification(req, res) {
  const { pickupId, type } = req.query;
  if (!TYPES.includes(type)) throw new ApiError(400, "VALIDATION_ERROR", "Invalid type.");

  const pickup = await Pickup.findById(pickupId).populate("collector", "name");
  if (!pickup) throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");

  const name = pickup.collector ? pickup.collector.name : null;
  const time = pickup.scheduledPickupTime.toLocaleString("en-GB", { timeZone: "Asia/Dhaka" });
  const delay = pickup.activity.find((a) => a.type === "delay_reported");
  let text;

  if (type === "assignment" && name) {
    text = `Hello ${name}, please collect ${pickup.foodName} from ${pickup.pickupLocation} at ${time}.`;
  } else if (type === "reminder" && pickup.status === "assigned") {
    text = `Reminder: collect ${pickup.foodName} from ${pickup.pickupLocation} at ${time}.`;
  } else if (type === "delay" && delay) {
    text = `${pickup.foodName} to ${pickup.destination} is delayed. Reason: ${delay.reason}.`;
  } else if (type === "cancellation" && pickup.status === "cancelled") {
    text = `${pickup.foodName} pickup is cancelled. Reason: ${pickup.cancellationReason}.`;
  } else {
    throw new ApiError(409, "PREVIEW_NOT_APPLICABLE", `No ${type} message for a ${pickup.status} pickup.`);
  }

  res.json({ success: true, data: { type, recipient: name, text, sent: false } });
}

module.exports = { previewNotification };
