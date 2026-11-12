const mongoose = require("mongoose");

// Delivery progress is NOT stored here: it is derived from the linked pickup's status
// so the two records can never disagree. This model stores only what the receiver does.
const DELIVERY_STATUS_BY_PICKUP_STATUS = {
  pending: "awaiting_assignment",
  assigned: "scheduled",
  collected: "picked_up",
  in_transit: "in_transit",
  delivered: "delivered",
  cancelled: "cancelled"
};
const DELIVERY_STATUSES = [...new Set(Object.values(DELIVERY_STATUS_BY_PICKUP_STATUS))];

const ACCEPTANCE_STATUSES = ["pending", "accepted", "disputed"];
const DISPUTE_REASONS = [
  "quantity_mismatch",
  "quality_issue",
  "spoiled",
  "wrong_item",
  "damaged_packaging",
  "late_delivery",
  "other"
];
const DISPUTE_STATUSES = ["open", "under_review", "resolved", "rejected"];
const OPEN_DISPUTE_STATUSES = ["open", "under_review"];

const receiptSchema = new mongoose.Schema(
  {
    receivedQuantity: { type: Number, required: true, min: 0 },
    unit: { type: String, required: true },
    receiverName: { type: String, required: true, trim: true, maxlength: 100 },
    receivedAt: { type: Date, required: true },
    notes: { type: String, trim: true, maxlength: 1000, default: "" },
    recordedAt: { type: Date, required: true }
  },
  { _id: false }
);

const disputeSchema = new mongoose.Schema({
  reason: { type: String, enum: DISPUTE_REASONS, required: true },
  description: { type: String, required: true, trim: true, maxlength: 1000 },
  status: { type: String, enum: DISPUTE_STATUSES, default: "open" },
  createdAt: { type: Date, required: true, default: Date.now }
});

const deliverySchema = new mongoose.Schema(
  {
    pickup: { type: mongoose.Schema.Types.ObjectId, ref: "Pickup", required: true, unique: true },
    acceptanceStatus: { type: String, enum: ACCEPTANCE_STATUSES, default: "pending" },
    receipt: { type: receiptSchema, default: null },
    disputes: { type: [disputeSchema], default: [] },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true, collection: "deliveries" }
);

deliverySchema.index({ acceptanceStatus: 1 });

module.exports = mongoose.model("Delivery", deliverySchema);
Object.assign(module.exports, {
  DELIVERY_STATUS_BY_PICKUP_STATUS,
  DELIVERY_STATUSES,
  ACCEPTANCE_STATUSES,
  DISPUTE_REASONS,
  DISPUTE_STATUSES,
  OPEN_DISPUTE_STATUSES
});
