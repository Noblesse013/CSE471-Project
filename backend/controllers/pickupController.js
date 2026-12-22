// Pickups: a coordinator arranges a pickup for one of their reservations, assigns one of their own
// collectors, and the collector moves it along: assigned -> collected -> in_transit -> delivered.
const mongoose = require("mongoose");
const Pickup = require("../models/Pickup");
const Collector = require("../models/Collector");
const Delivery = require("../models/Delivery");
const Reservation = require("../models/Reservation");
const FoodListing = require("../models/FoodListing");
const FoodRequest = require("../models/FoodRequest");
const { ApiError } = require("../utils/apiResponse");
const { todayInDhaka, addDays } = require("../utils/availability");
const { releaseReservationStock } = require("../utils/reservationStock");
// Called through the module (not destructured) so tests can make it fail on purpose.
const foodOutcome = require("../utils/foodOutcome");
const {
  notifyAssignment,
  notifyStatusChange,
  notifyDelay,
  notifyCancellation,
  notifyProblem
} = require("../utils/pickupNotify");
const {
  fail,
  requireObjectBody,
  rejectUnknownFields,
  readString,
  readNumber,
  readDate
} = require("../utils/eventHelpers");

const { PICKUP_STATUSES, STATUS_TRANSITIONS, ACTIVE_STATUSES, TERMINAL_STATUSES, PROBLEM_TYPES, isLate } = Pickup;

// Everything a pickup page needs: the collector to contact, the coordinator who arranged it,
// the reservation it fulfils, and the names behind the activity log.
const PICKUP_POPULATE = [
  { path: "collector", select: "name phone vehicleType availability isActive" },
  { path: "coordinator", select: "name email" },
  { path: "reservation", select: "listing request coordinator quantity unit requestQuantity status" },
  { path: "activity.actor", select: "name role" },
  { path: "activity.collector", select: "name phone" },
  { path: "activity.previousCollector", select: "name phone" }
];

const isAdmin = (user) => Boolean(user) && user.role === "admin";

// The API view of a pickup adds the computed #85 "late" flag. It is never stored, so it is always
// right without a background job.
function pickupView(pickup, now = new Date()) {
  const data = typeof pickup.toObject === "function" ? pickup.toObject() : { ...pickup };
  return { ...data, late: isLate(pickup, now) };
}

// `coordinator` may be an ObjectId or a populated user document.
function coordinatorId(pickup) {
  const value = pickup.coordinator;
  return value && value._id ? value._id : value;
}

// Admins can see and manage every pickup. A coordinator only sees the ones they arranged.
function canUsePickup(user, pickup) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  const owner = coordinatorId(pickup);
  return Boolean(owner) && String(owner) === String(user._id);
}

async function findVisiblePickup(id, user) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const pickup = await Pickup.findById(id);
  // Someone else's pickup answers 404, exactly like a missing one, so its existence isn't revealed.
  if (!pickup || !canUsePickup(user, pickup)) {
    throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");
  }
  return pickup;
}

async function findAssignedCollector(user) {
  const collector = await Collector.findOne({ user: user._id });
  if (!collector || !collector.isActive) {
    throw new ApiError(404, "COLLECTOR_NOT_FOUND", "Collector account not found.");
  }
  return collector;
}

async function findAssignedPickup(id, user) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const collector = await findAssignedCollector(user);
  const pickup = await Pickup.findOne({ _id: id, collector: collector._id });
  if (!pickup) throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.");
  return pickup;
}

// A collector finds only the pickups assigned to them; a coordinator or admin, the ones they may use.
const findPickupFor = (req) => (req.user.role === "collector"
  ? findAssignedPickup(req.params.id, req.user)
  : findVisiblePickup(req.params.id, req.user));

const pickupChangedError = () =>
  new ApiError(409, "PICKUP_CHANGED", "This pickup changed a moment ago. Reload it and try again.");
const pickupExistsError = () =>
  new ApiError(409, "PICKUP_ALREADY_EXISTS", "A pickup is already arranged for this reservation.");
const reservationNotActiveError = (status) =>
  new ApiError(409, `RESERVATION_${status.toUpperCase()}`, `This reservation is already ${status}.`);

// Lets the reservation have a pickup arranged again.
const unlockReservation = (reservationId) =>
  Reservation.updateOne({ _id: reservationId, pickupLocked: true }, { $set: { pickupLocked: false } });

const sendPickupList = (res, pickups) =>
  res.json({ success: true, count: pickups.length, data: pickups.map((pickup) => pickupView(pickup)) });

// API 1 - GET /api/pickups?status=pending
// Admins see every pickup; a coordinator sees only the pickups they arranged.
async function listPickups(req, res) {
  const { status, destination } = req.query;
  if (status && !PICKUP_STATUSES.includes(status)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid status.");
  }

  const filter = {};
  if (!isAdmin(req.user)) filter.coordinator = req.user._id;
  if (status) filter.status = status;
  if (destination) filter.destination = { $regex: destination, $options: "i" };

  const pickups = await Pickup.find(filter)
    .sort({ scheduledPickupTime: 1, _id: 1 })
    .populate(PICKUP_POPULATE);
  sendPickupList(res, pickups);
}

// GET /api/pickups/assigned: the logged-in collector's pickups for today in Dhaka.
async function listAssignedPickups(req, res) {
  const collector = await findAssignedCollector(req.user);
  const today = todayInDhaka();
  const start = new Date(`${today}T00:00:00+06:00`);
  const end = new Date(`${addDays(today, 1)}T00:00:00+06:00`);
  const pickups = await Pickup.find({
    collector: collector._id,
    scheduledPickupTime: { $gte: start, $lt: end }
  })
    .sort({ scheduledPickupTime: 1, _id: 1 })
    .populate(PICKUP_POPULATE);
  sendPickupList(res, pickups);
}

// API 2 - GET /api/pickups/:id
async function getPickup(req, res) {
  const pickup = await findVisiblePickup(req.params.id, req.user);
  await pickup.populate(PICKUP_POPULATE);

  const delivery = await Delivery.findOne({ pickup: pickup._id });
  res.json({ success: true, data: { pickup: pickupView(pickup), delivery } });
}

// API 3 (#83) - POST /api/reservations/:id/pickup
//   body: { scheduledPickupTime?, estimatedTravelMinutes?, instructions? }
// Food, amount, unit, pickup address and window come from the post; the destination comes from
// the request. Only the coordinator who made the reservation can arrange it.
async function createPickupFromReservation(req, res) {
  const body = req.body === undefined ? {} : requireObjectBody(req.body);
  rejectUnknownFields(body, ["scheduledPickupTime", "estimatedTravelMinutes", "instructions"]);

  const scheduledPickupTime = readDate(body, "scheduledPickupTime", { future: true });
  const estimatedTravelMinutes = readNumber(body, "estimatedTravelMinutes", { integer: true, min: 1, max: 720 });
  const instructions = readString(body, "instructions", { max: 1000 }) || "";

  if (!mongoose.isValidObjectId(req.params.id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const reservation = await Reservation.findById(req.params.id);
  if (!reservation || String(reservation.coordinator) !== String(req.user._id)) {
    throw new ApiError(404, "RESERVATION_NOT_FOUND", "Reservation not found.");
  }
  if (reservation.status !== "active") throw reservationNotActiveError(reservation.status);

  const [listing, request] = await Promise.all([
    FoodListing.findById(reservation.listing),
    FoodRequest.findById(reservation.request)
  ]);
  if (!listing) throw new ApiError(409, "RESERVATION_INCOMPLETE", "The food post for this reservation is missing.");
  if (!request) throw new ApiError(409, "RESERVATION_INCOMPLETE", "The food request for this reservation is missing.");

  const now = new Date();
  if (listing.pickupEnd <= now) {
    throw new ApiError(409, "PICKUP_WINDOW_ENDED", "The donor's pickup window has already ended.");
  }

  if (await Pickup.exists({ reservation: reservation._id, active: true })) throw pickupExistsError();
  if (await Pickup.exists({ reservation: reservation._id, status: "delivered" })) {
    throw new ApiError(409, "RESERVATION_ALREADY_DELIVERED", "This reservation's food was already delivered.");
  }

  // Default to the start of the donor's window, or now if the window is already open.
  const scheduled = scheduledPickupTime || (listing.pickupStart > now ? listing.pickupStart : now);
  if (scheduled < listing.pickupStart || scheduled > listing.pickupEnd) {
    fail("scheduledPickupTime must be inside the donor's pickup window.");
  }

  // Lock the reservation while the pickup is made, so two requests can't both make one.
  const claimed = await Reservation.findOneAndUpdate(
    {
      _id: reservation._id,
      coordinator: req.user._id,
      status: "active",
      pickupLocked: { $ne: true }
    },
    { $set: { pickupLocked: true } },
    { new: true }
  );
  if (!claimed) {
    const current = await Reservation.findById(reservation._id);
    if (!current || String(current.coordinator) !== String(req.user._id)) {
      throw new ApiError(404, "RESERVATION_NOT_FOUND", "Reservation not found.");
    }
    if (current.status !== "active") throw reservationNotActiveError(current.status);
    if (await Pickup.exists({ reservation: current._id, active: true })) throw pickupExistsError();
    throw new ApiError(409, "PICKUP_CREATION_IN_PROGRESS", "A pickup is already being arranged for this reservation.");
  }

  let pickup;
  try {
    pickup = await Pickup.create({
      reservation: reservation._id,
      coordinator: req.user._id,
      foodName: listing.title,
      quantity: reservation.quantity,
      unit: reservation.unit,
      pickupLocation: listing.pickupLocation.address,
      destination: request.location.address,
      scheduledPickupTime: scheduled,
      pickupWindowStart: listing.pickupStart,
      pickupWindowEnd: listing.pickupEnd,
      estimatedTravelMinutes: estimatedTravelMinutes ?? 45,
      instructions,
      status: "pending",
      activity: [{ type: "created", toStatus: "pending", actor: req.user._id }]
    });
  } catch (error) {
    await unlockReservation(reservation._id);
    // The unique index allows only one active pickup per reservation, even if two requests race.
    if (error.code === 11000) throw pickupExistsError();
    throw error;
  }

  res.status(201).json({
    success: true,
    message: "Pickup arranged. Choose a collector next.",
    data: { pickup: pickupView(pickup) }
  });
}

// API 4 - PATCH /api/pickups/:id/assignment   body: { collectorId, note?, expectedCollectorId? }
// Assigns a pending pickup, or reassigns an assigned one. `expectedCollectorId` is the collector
// the coordinator saw: it is required for a reassignment, so two coordinators can't silently
// overwrite each other. Every assignment and reassignment is added to the activity log.
async function assignCollector(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["collectorId", "note", "expectedCollectorId"]);
  const collectorId = readString(body, "collectorId", { required: true, max: 50 });
  const expectedCollectorId = readString(body, "expectedCollectorId", { max: 50 });
  const note = readString(body, "note", { max: 500 });

  if (!mongoose.isValidObjectId(collectorId)) fail("collectorId is not a valid id.");
  if (expectedCollectorId && !mongoose.isValidObjectId(expectedCollectorId)) {
    fail("expectedCollectorId is not a valid id.");
  }

  const pickup = await findVisiblePickup(req.params.id, req.user);
  if (!["pending", "assigned"].includes(pickup.status)) {
    throw new ApiError(409, "PICKUP_NOT_ASSIGNABLE", `A ${pickup.status} pickup cannot be assigned.`);
  }

  const reassigning = pickup.status === "assigned";
  if (reassigning) {
    if (!expectedCollectorId) {
      throw new ApiError(409, "REASSIGN_REQUIRED", "This pickup already has a collector. Send expectedCollectorId to reassign it.");
    }
    if (String(expectedCollectorId) !== String(pickup.collector)) {
      throw new ApiError(409, "ASSIGNMENT_CHANGED", "The collector changed a moment ago. Reload the pickup and try again.");
    }
  }
  if (pickup.collector && String(pickup.collector) === String(collectorId)) {
    throw new ApiError(409, "COLLECTOR_ALREADY_ASSIGNED", "This collector is already assigned to the pickup.");
  }

  const collector = await Collector.findById(collectorId);
  if (!collector) throw new ApiError(404, "COLLECTOR_NOT_FOUND", "Collector not found.");

  // A coordinator may use only their own collectors. Older pickups have no coordinator and older
  // collectors have no owner, so admins can still manage those.
  const owner = coordinatorId(pickup);
  if (owner && (!collector.coordinator || String(collector.coordinator) !== String(owner))) {
    if (isAdmin(req.user)) {
      throw new ApiError(409, "COLLECTOR_NOT_OWNED", "That collector belongs to a different coordinator.");
    }
    throw new ApiError(404, "COLLECTOR_NOT_FOUND", "Collector not found.");
  }
  if (!Collector.isEligible(collector)) {
    throw new ApiError(409, "COLLECTOR_NOT_ELIGIBLE", "Collector must be active and available.");
  }

  const previousCollectorId = pickup.collector || null;
  const activity = {
    type: reassigning ? "reassigned" : "assigned",
    fromStatus: pickup.status,
    toStatus: "assigned",
    actor: req.user._id,
    collector: collector._id,
    note
  };
  if (pickup.collector) activity.previousCollector = pickup.collector;

  // One conditional update: if the pickup was assigned or changed since we read it, nothing happens.
  const updated = await Pickup.findOneAndUpdate(
    { _id: pickup._id, status: pickup.status, collector: pickup.collector || null },
    { $set: { status: "assigned", collector: collector._id, active: true }, $push: { activity } },
    { new: true }
  );
  if (!updated) throw pickupChangedError();

  const delivery = await foodOutcome.ensureDelivery(updated._id);
  await notifyAssignment(updated, { reassigned: reassigning, previousCollectorId });
  await updated.populate(PICKUP_POPULATE);
  res.json({
    success: true,
    message: reassigning ? "Collector reassigned." : "Collector assigned.",
    data: { pickup: pickupView(updated), delivery }
  });
}

// A delivered pickup completes its reservation. If the reservation is no longer active, the
// delivery is undone (back to `fromStatus`) and the request fails.
async function completeReservation(updated, fromStatus) {
  const completed = await Reservation.findOneAndUpdate(
    { _id: updated.reservation, status: "active" },
    { $set: { status: "completed" } },
    { new: true }
  );
  if (completed) return;

  const finalActivity = updated.activity[updated.activity.length - 1];
  const rolledBack = await Pickup.findOneAndUpdate(
    { _id: updated._id, status: "delivered", deliveredAt: updated.deliveredAt },
    {
      $set: { status: fromStatus, active: true, deliveredAt: null },
      $pull: { activity: { _id: finalActivity && finalActivity._id } }
    },
    { new: true }
  );
  if (!rolledBack) {
    throw new ApiError(500, "DELIVERY_ROLLBACK_FAILED", "Delivery could not be completed safely. Contact support.");
  }
  throw new ApiError(409, "RESERVATION_NOT_ACTIVE", "This reservation is no longer active.");
}

// API 5 - PATCH /api/pickups/:id/status
//   body: { status, note, reason }  or  { event: "delay", reason, revisedArrivalTime }
async function updatePickupStatus(req, res) {
  const body = requireObjectBody(req.body);
  const { status, note, reason, event } = body;
  const collectorActor = req.user.role === "collector";
  const pickup = await findPickupFor(req);

  // A delay is saved in the activity log. The status does not change.
  if (event === "delay") {
    const delayReason = readString(body, "reason", { required: true, max: 300 });
    const revisedArrivalTime = readDate(body, "revisedArrivalTime", { future: true });
    if (TERMINAL_STATUSES.includes(pickup.status)) {
      throw new ApiError(409, "PICKUP_FINISHED", "Pickup is already finished.");
    }

    pickup.activity.push({
      type: "delay_reported",
      actor: req.user._id,
      statusAtEvent: pickup.status,
      reason: delayReason,
      revisedArrivalTime
    });
    if (revisedArrivalTime) pickup.revisedArrivalTime = revisedArrivalTime;
    await pickup.save();
    await notifyDelay(pickup, { reason: delayReason, revisedArrivalTime, actor: req.user });
    return res.json({ success: true, message: "Delay reported.", data: pickupView(pickup) });
  }

  if (!status) throw new ApiError(400, "VALIDATION_ERROR", "status is required.");
  if (collectorActor && !["collected", "in_transit", "delivered"].includes(status)) {
    throw new ApiError(403, "COLLECTOR_ACTION_NOT_ALLOWED", "Collectors can only advance their assigned pickup status.");
  }
  if (!STATUS_TRANSITIONS[pickup.status].includes(status)) {
    throw new ApiError(409, "INVALID_TRANSITION", `Cannot change status from ${pickup.status} to ${status}.`);
  }
  if (status === "cancelled" && !reason) {
    throw new ApiError(400, "VALIDATION_ERROR", "reason is required to cancel.");
  }

  const changes = { status };
  if (status === "cancelled") changes.cancellationReason = reason;
  if (status === "delivered") changes.deliveredAt = new Date();
  // Delivered and cancelled pickups stop being the reservation's one active pickup.
  if (Pickup.TERMINAL_STATUSES.includes(status)) changes.active = false;

  // Update only if the status is still the one we checked, so two requests can't both change it.
  const updateFilter = { _id: pickup._id, status: pickup.status };
  if (collectorActor) updateFilter.collector = pickup.collector;
  const updated = await Pickup.findOneAndUpdate(
    updateFilter,
    {
      ...changes,
      $push: {
        activity: {
          type: "status_changed",
          actor: req.user._id,
          fromStatus: pickup.status,
          toStatus: status,
          reason,
          note
        }
      }
    },
    { new: true }
  );
  if (!updated) throw new ApiError(409, "STATUS_CHANGED", "Status was changed by another request. Try again.");
  if (status === "delivered" && updated.reservation) await completeReservation(updated, pickup.status);
  if (status === "cancelled" && updated.reservation) await unlockReservation(updated.reservation);

  // Start the food's outcome record. Best-effort: the delivery is already saved, and if this
  // fails, the record is filled the first time someone reads the outcome.
  if (status === "delivered") {
    try {
      await foodOutcome.recordDeliveredOutcome(updated);
    } catch (error) {
      console.error("Couldn't start the food outcome record:", error.message);
    }
  }

  if (status === "cancelled") {
    await notifyCancellation(updated, { reason, actor: req.user });
  } else {
    await notifyStatusChange(updated, { toStatus: status, actor: req.user });
  }

  res.json({ success: true, message: `Status changed to ${status}.`, data: pickupView(updated) });
}

// POST /api/pickups/:id/delay   body: { reason, revisedArrivalTime }
// The assigned collector or the coordinator who arranged the pickup reports a new arrival time.
// The status stays the same; the original window and the activity history are kept (#85).
async function reportDelay(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason", "revisedArrivalTime"]);
  const reason = readString(body, "reason", { required: true, max: 300 });
  const revisedArrivalTime = readDate(body, "revisedArrivalTime", { required: true, future: true });

  const collectorActor = req.user.role === "collector";
  const pickup = await findPickupFor(req);
  if (!ACTIVE_STATUSES.includes(pickup.status)) {
    throw new ApiError(409, "PICKUP_NOT_ACTIVE", `A ${pickup.status} pickup can't be delayed.`);
  }

  const updateFilter = { _id: pickup._id, status: pickup.status };
  if (collectorActor) updateFilter.collector = pickup.collector;
  const updated = await Pickup.findOneAndUpdate(
    updateFilter,
    {
      $set: { revisedArrivalTime },
      $push: {
        activity: {
          type: "delay_reported",
          actor: req.user._id,
          statusAtEvent: pickup.status,
          reason,
          revisedArrivalTime
        }
      }
    },
    { new: true }
  );
  if (!updated) throw pickupChangedError();

  await notifyDelay(updated, { reason, revisedArrivalTime, actor: req.user });
  await updated.populate(PICKUP_POPULATE);
  res.json({ success: true, message: "Delay reported.", data: { pickup: pickupView(updated) } });
}

// POST /api/pickups/:id/problem   body: { type, note }
// The assigned collector reports a problem. The pickup status does not change; the
// coordinator decides whether to reassign, cancel or contact the donor.
async function reportProblem(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["type", "note"]);
  const type = readString(body, "type", { required: true, max: 50 });
  if (!PROBLEM_TYPES.includes(type)) {
    fail(`type must be one of: ${PROBLEM_TYPES.join(", ")}.`);
  }
  const note = readString(body, "note", { required: true, max: 500 });

  const pickup = await findAssignedPickup(req.params.id, req.user);
  if (!ACTIVE_STATUSES.includes(pickup.status)) {
    throw new ApiError(409, "PICKUP_NOT_ACTIVE", `A ${pickup.status} pickup can't have a problem reported.`);
  }

  const updated = await Pickup.findOneAndUpdate(
    { _id: pickup._id, collector: pickup.collector, status: pickup.status },
    {
      $push: {
        activity: {
          type: "problem_reported",
          actor: req.user._id,
          statusAtEvent: pickup.status,
          problemType: type,
          note
        }
      }
    },
    { new: true }
  );
  if (!updated) throw pickupChangedError();

  await notifyProblem(updated, { type, note });
  await updated.populate(PICKUP_POPULATE);
  res.json({
    success: true,
    message: "Problem reported. Your coordinator has been told.",
    data: { pickup: pickupView(updated) }
  });
}

// POST /api/pickups/:id/cancel   body: { reason }
// Only the coordinator who arranged the pickup (or an admin) can cancel it. Cancelling also
// cancels the reservation. The food goes back to the donor's post only while its pickup window is
// still open (#85), and the reservation flip makes that return happen exactly once.
async function cancelPickup(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason"]);
  const reason = readString(body, "reason", { required: true, max: 300 });

  const pickup = await findVisiblePickup(req.params.id, req.user);
  if (TERMINAL_STATUSES.includes(pickup.status) || !pickup.active) {
    throw new ApiError(409, "PICKUP_FINISHED", "This pickup is already finished.");
  }

  const now = new Date();
  const updated = await Pickup.findOneAndUpdate(
    { _id: pickup._id, status: pickup.status, active: true },
    {
      $set: { status: "cancelled", active: false, cancellationReason: reason },
      $push: {
        activity: {
          type: "status_changed",
          actor: req.user._id,
          fromStatus: pickup.status,
          toStatus: "cancelled",
          reason
        }
      }
    },
    { new: true }
  );
  if (!updated) throw pickupChangedError();

  let reservation = null;
  let foodReturned = false;
  if (updated.reservation) {
    reservation = await Reservation.findOneAndUpdate(
      { _id: updated.reservation, status: "active" },
      { $set: { status: "cancelled", cancelledAt: now, pickupLocked: false } },
      { new: true }
    );
    if (reservation) {
      const released = await releaseReservationStock(reservation, { now, onlyIfWindowOpen: true });
      foodReturned = released.foodReturned;
    } else {
      // The reservation was already cancelled or completed; just make sure it isn't left locked.
      await unlockReservation(updated.reservation);
    }
  }

  await notifyCancellation(updated, { reason, foodReturned, actor: req.user });
  await updated.populate(PICKUP_POPULATE);
  res.json({
    success: true,
    message: foodReturned
      ? "Pickup cancelled. The food is back on the donor's post."
      : "Pickup cancelled. The pickup window has ended, so the food was not returned.",
    data: {
      pickup: pickupView(updated),
      reservation: reservation
        ? { _id: reservation._id, status: reservation.status, cancelledAt: reservation.cancelledAt }
        : null,
      foodReturned
    }
  });
}

// A compact pickup view for the reservation lists (coordinator and donor dashboards).
function pickupSummary(pickup) {
  const collector = pickup.collector && pickup.collector.name !== undefined ? pickup.collector : null;
  return {
    _id: pickup._id,
    status: pickup.status,
    active: pickup.active !== false,
    late: isLate(pickup),
    scheduledPickupTime: pickup.scheduledPickupTime,
    pickupWindowStart: pickup.pickupWindowStart,
    pickupWindowEnd: pickup.pickupWindowEnd,
    revisedArrivalTime: pickup.revisedArrivalTime || null,
    cancellationReason: pickup.cancellationReason || null,
    collector: collector
      ? { _id: collector._id, name: collector.name }
      : null,
    activity: (pickup.activity || []).map((event) => ({
      type: event.type,
      fromStatus: event.fromStatus || null,
      toStatus: event.toStatus || null,
      statusAtEvent: event.statusAtEvent || null,
      at: event.at,
      reason: event.reason || null,
      note: event.note || null,
      problemType: event.problemType || null,
      revisedArrivalTime: event.revisedArrivalTime || null,
      actor: event.actor && event.actor.name !== undefined
        ? { name: event.actor.name, role: event.actor.role }
        : null,
      collector: event.collector && event.collector.name !== undefined ? event.collector.name : null,
      previousCollector: event.previousCollector && event.previousCollector.name !== undefined
        ? event.previousCollector.name
        : null
    })),
    createdAt: pickup.createdAt
  };
}

// The pickups of these reservations, and the newest one of each as a summary.
// Returns { pickups, pickupByReservation } (reservation id -> summary).
async function latestPickups(reservations) {
  const pickups = await Pickup.find({ reservation: { $in: reservations.map((r) => r._id) } })
    .sort({ createdAt: -1, _id: -1 })
    .populate("collector", "name")
    .populate("activity.actor", "name role")
    .populate("activity.collector", "name")
    .populate("activity.previousCollector", "name")
    .lean();
  const pickupByReservation = new Map();
  for (const pickup of pickups) {
    const key = String(pickup.reservation);
    if (!pickupByReservation.has(key)) pickupByReservation.set(key, pickupSummary(pickup));
  }
  return { pickups, pickupByReservation };
}

module.exports = {
  listPickups,
  listAssignedPickups,
  getPickup,
  createPickupFromReservation,
  assignCollector,
  updatePickupStatus,
  reportDelay,
  reportProblem,
  cancelPickup,
  pickupSummary,
  latestPickups
};
