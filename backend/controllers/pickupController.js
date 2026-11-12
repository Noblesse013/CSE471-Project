const Pickup = require("../models/Pickup");
const Collector = require("../models/Collector");
const Delivery = require("../models/Delivery");
const { ApiError } = require("../utils/apiResponse");

const { PICKUP_STATUSES, STATUS_TRANSITIONS } = Pickup;

// API 1 - GET /api/pickups?status=pending
async function listPickups(req, res) {
  const { status, destination } = req.query;
  if (status && !PICKUP_STATUSES.includes(status)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid status.");
  }

  const filter = {};
  if (status) filter.status = status;
  if (destination) filter.destination = { $regex: destination, $options: "i" };

  const pickups = await Pickup.find(filter).populate("collector", "name phone");
  res.json({ success: true, count: pickups.length, data: pickups });
}

// API 2 - GET /api/pickups/:id
async function getPickup(req, res) {
  const pickup = await Pickup.findById(req.params.id).populate("collector", "name phone");
  if (!pickup) throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");

  const delivery = await Delivery.findOne({ pickup: pickup._id });
  res.json({ success: true, data: { pickup, delivery } });
}

// API 4 - PATCH /api/pickups/:id/assignment   body: { collectorId, note }
async function assignCollector(req, res) {
  const { collectorId, note } = req.body;

  const pickup = await Pickup.findById(req.params.id);
  if (!pickup) throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");

  const collector = await Collector.findById(collectorId);
  if (!collector) throw new ApiError(404, "COLLECTOR_NOT_FOUND", "Collector not found.");
  if (!collector.isActive || collector.availability !== "available") {
    throw new ApiError(409, "COLLECTOR_NOT_ELIGIBLE", "Collector must be active and available.");
  }

  // Update only if the pickup is still pending, so it can never be assigned twice.
  const updated = await Pickup.findOneAndUpdate(
    { _id: pickup._id, status: "pending" },
    { status: "assigned", collector: collectorId, $push: { activity: { type: "assigned", collector: collectorId, note } } },
    { new: true }
  );
  if (!updated) throw new ApiError(409, "NOT_PENDING", "Pickup is not pending.");

  const delivery = await Delivery.create({ pickup: pickup._id });
  res.json({ success: true, message: "Collector assigned.", data: { pickup: updated, delivery } });
}

// API 5 - PATCH /api/pickups/:id/status
//   body: { status, note, reason }  or  { event: "delay", reason, revisedArrivalTime }
async function updatePickupStatus(req, res) {
  const { status, note, reason, event, revisedArrivalTime } = req.body;

  const pickup = await Pickup.findById(req.params.id);
  if (!pickup) throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");

  // A delay is saved in the activity log. The status does not change.
  if (event === "delay") {
    if (!reason) throw new ApiError(400, "VALIDATION_ERROR", "reason is required.");
    if (revisedArrivalTime && new Date(revisedArrivalTime) < new Date()) {
      throw new ApiError(400, "VALIDATION_ERROR", "revisedArrivalTime must be in the future.");
    }
    if (pickup.status === "delivered" || pickup.status === "cancelled") {
      throw new ApiError(409, "PICKUP_FINISHED", "Pickup is already finished.");
    }

    pickup.activity.push({ type: "delay_reported", reason, revisedArrivalTime });
    if (revisedArrivalTime) pickup.revisedArrivalTime = revisedArrivalTime;
    await pickup.save();
    return res.json({ success: true, message: "Delay reported.", data: pickup });
  }

  if (!status) throw new ApiError(400, "VALIDATION_ERROR", "status is required.");
  if (!STATUS_TRANSITIONS[pickup.status].includes(status)) {
    throw new ApiError(409, "INVALID_TRANSITION", `Cannot change status from ${pickup.status} to ${status}.`);
  }
  if (status === "cancelled" && !reason) {
    throw new ApiError(400, "VALIDATION_ERROR", "reason is required to cancel.");
  }

  const changes = { status };
  if (status === "cancelled") changes.cancellationReason = reason;
  if (status === "delivered") changes.deliveredAt = new Date();

  // Update only if the status is still the one we checked, so two requests can't both change it.
  const updated = await Pickup.findOneAndUpdate(
    { _id: pickup._id, status: pickup.status },
    { ...changes, $push: { activity: { type: "status_changed", fromStatus: pickup.status, toStatus: status, reason, note } } },
    { new: true }
  );
  if (!updated) throw new ApiError(409, "STATUS_CHANGED", "Status was changed by another request. Try again.");

  res.json({ success: true, message: `Status changed to ${status}.`, data: updated });
}

module.exports = { listPickups, getPickup, assignCollector, updatePickupStatus };
