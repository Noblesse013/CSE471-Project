// #28 A coordinator holding part of a food post for one of their food requests.
const mongoose = require("mongoose");
const { UNITS } = require("../utils/units");

//   active    -> the food is held for the coordinator
//   cancelled -> the coordinator let it go; the food went back to the post
//   completed -> picked up (set by the pickup flow in Module 2)
const RESERVATION_STATUSES = ["active", "cancelled", "completed"];

const reservationSchema = new mongoose.Schema(
  {
    listing: { type: mongoose.Schema.Types.ObjectId, ref: "FoodListing", required: true, index: true },
    request: { type: mongoose.Schema.Types.ObjectId, ref: "FoodRequest", required: true, index: true },
    coordinator: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    // In the food post's unit: this is what came off its remainingQuantity.
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, enum: UNITS, required: true },
    // The same amount in the request's unit (500 g on a kg request is 0.5): what went on its reservedQuantity.
    requestQuantity: { type: Number, required: true, min: 0 },
    status: { type: String, enum: RESERVATION_STATUSES, default: "active" },
    cancelledAt: { type: Date, default: null },
    // Prevent cancellation while a pickup is being created or remains active.
    pickupLocked: { type: Boolean, default: false }
  },
  { timestamps: true, collection: "reservations" }
);

module.exports = mongoose.model("Reservation", reservationSchema);
module.exports.RESERVATION_STATUSES = RESERVATION_STATUSES;
