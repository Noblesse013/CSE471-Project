const mongoose = require("mongoose");

const PICKUP_STATUSES = ["pending", "assigned", "collected", "in_transit", "delivered", "cancelled"];
const TERMINAL_STATUSES = ["delivered", "cancelled"];
const ACTIVE_STATUSES = ["assigned", "collected", "in_transit"];

// pending -> assigned happens only through PATCH /api/pickups/:id/assignment.
const STATUS_TRANSITIONS = {
  pending: ["cancelled"],
  assigned: ["collected", "cancelled"],
  collected: ["in_transit", "cancelled"],
  in_transit: ["delivered", "cancelled"],
  delivered: [],
  cancelled: []
};

const UNITS = ["kg", "g", "litre", "ml", "piece", "packet", "box", "tray", "plate", "meal_box"];
const ACTIVITY_TYPES = ["created", "assigned", "reassigned", "status_changed", "cancelled", "delay_reported"];

const activitySchema = new mongoose.Schema({
  type: { type: String, enum: ACTIVITY_TYPES, required: true },
  fromStatus: { type: String, enum: PICKUP_STATUSES },
  toStatus: { type: String, enum: PICKUP_STATUSES },
  statusAtEvent: { type: String, enum: PICKUP_STATUSES },
  // Who made the change (#83): the coordinator, collector or admin who pressed the button.
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  collector: { type: mongoose.Schema.Types.ObjectId, ref: "Collector" },
  previousCollector: { type: mongoose.Schema.Types.ObjectId, ref: "Collector" },
  reason: { type: String, trim: true, maxlength: 300 },
  revisedArrivalTime: { type: Date },
  note: { type: String, trim: true, maxlength: 500 },
  at: { type: Date, default: Date.now, required: true }
});

const pickupSchema = new mongoose.Schema(
  {
    // Module 2 (#83): the reservation this pickup fulfils. Assignment 03's seed pickups have no
    // reservation, so it stays optional.
    reservation: { type: mongoose.Schema.Types.ObjectId, ref: "Reservation", default: null },
    // The coordinator who arranged it. A pickup with no coordinator is an old admin-only record.
    coordinator: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    foodName: { type: String, required: true, trim: true, minlength: 2, maxlength: 120 },
    quantity: {
      type: Number,
      required: true,
      validate: { validator: (v) => v > 0, message: "quantity must be greater than 0." }
    },
    unit: { type: String, enum: UNITS, required: true },
    pickupLocation: { type: String, required: true, trim: true, maxlength: 200 },
    destination: { type: String, required: true, trim: true, maxlength: 200 },
    scheduledPickupTime: { type: Date, required: true },
    // The donor's full window, copied from the food post so it stays readable with the pickup.
    pickupWindowStart: { type: Date, default: null },
    pickupWindowEnd: { type: Date, default: null },
    estimatedTravelMinutes: { type: Number, min: 1, max: 720, default: 45 },
    collector: { type: mongoose.Schema.Types.ObjectId, ref: "Collector", default: null },
    instructions: { type: String, trim: true, maxlength: 1000, default: "" },
    status: { type: String, enum: PICKUP_STATUSES, default: "pending" },
    // False once delivered or cancelled, so one reservation can get a new pickup (#83/#85).
    active: { type: Boolean, default: true },
    revisedArrivalTime: { type: Date, default: null },
    deliveredAt: { type: Date, default: null },
    cancellationReason: { type: String, trim: true, maxlength: 300, default: null },
    activity: { type: [activitySchema], default: [] },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true, collection: "pickups" }
);

pickupSchema.index({ status: 1, scheduledPickupTime: 1 });
pickupSchema.index({ collector: 1, status: 1 });
pickupSchema.index({ collector: 1, scheduledPickupTime: 1 });
pickupSchema.index({ coordinator: 1, status: 1, scheduledPickupTime: 1 });
// One active pickup per reservation. Old seed pickups have no reservation and stay out of the index.
pickupSchema.index(
  { reservation: 1 },
  { unique: true, partialFilterExpression: { active: true, reservation: { $type: "objectId" } } }
);

function estimatedArrival(pickup) {
  if (pickup.revisedArrivalTime) return pickup.revisedArrivalTime;
  const minutes = pickup.estimatedTravelMinutes || 45;
  return new Date(new Date(pickup.scheduledPickupTime).getTime() + minutes * 60 * 1000);
}

// #85 A pickup is late when the donor's window has ended and the food still hasn't been collected.
// Old Assignment 03 pickups have no window, so their scheduled time is the best end we have.
function isLate(pickup, now = new Date()) {
  if (!pickup || !["pending", "assigned"].includes(pickup.status)) return false;
  const end = pickup.pickupWindowEnd || pickup.scheduledPickupTime;
  return Boolean(end) && new Date(end) <= now;
}

module.exports = mongoose.model("Pickup", pickupSchema);
Object.assign(module.exports, {
  PICKUP_STATUSES,
  TERMINAL_STATUSES,
  ACTIVE_STATUSES,
  STATUS_TRANSITIONS,
  UNITS,
  ACTIVITY_TYPES,
  estimatedArrival,
  isLate
});
