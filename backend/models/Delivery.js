const mongoose = require("mongoose");
const { UNITS } = require("../utils/units");
const { COORDINATOR_TYPES } = require("./User");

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

// #99 Why food that is still remaining is thrown away (Round 4).
const DISPOSAL_REASONS = ["spoiled", "unsafe", "expired", "other"];

// #99 Food outcomes: where the delivered food went. Each part is an amount in the delivery's unit.
// Whatever is in no part is still "remaining"; that is worked out, never stored, by the one rule
// in utils/foodOutcome.js, so the parts and the remaining amount can't disagree.
const OUTCOME_PARTS = ["shortage", "accepted", "distributed", "rejectedUnsafe", "disputed", "disposed", "redirected"];
// #99 What can happen to an outcome: the delivery itself, the orphanage confirming what arrived,
// each street distribution by an outreach group, and later shortages and disposal (Round 4).
const OUTCOME_EVENTS = ["delivered", "confirmed", "distributed", "shortage", "disposed", "correction", "redirected"];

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

const quantitiesSchema = new mongoose.Schema(
  Object.fromEntries(OUTCOME_PARTS.map((part) => [part, { type: Number, min: 0, default: 0 }])),
  { _id: false }
);

const outcomeEventSchema = new mongoose.Schema({
  type: { type: String, enum: OUTCOME_EVENTS, required: true },
  // Who did it: the collector who marked the pickup delivered, the coordinator, or an admin.
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
  quantity: { type: Number, min: 0, default: null },
  // The amount this event put into each part, e.g. { accepted: 15, disputed: 3 }.
  parts: { type: quantitiesSchema, default: undefined },
  note: { type: String, trim: true, maxlength: 500, default: null },
  at: { type: Date, required: true, default: Date.now }
});

// #99 What the orphanage that received the food confirmed. Saved once; the amounts themselves are
// in `quantities` (what didn't arrive is the shortage).
const confirmationSchema = new mongoose.Schema(
  {
    received: { type: Number, required: true, min: 0 },
    safetyReason: { type: String, trim: true, maxlength: 300, default: null },
    disputeReason: { type: String, enum: [...DISPUTE_REASONS, null], default: null },
    disputeDetails: { type: String, trim: true, maxlength: 1000, default: null },
    note: { type: String, trim: true, maxlength: 500, default: null },
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    at: { type: Date, required: true }
  },
  { _id: false }
);

// #99 One street distribution by the outreach group that received the food: totals only. There is
// deliberately no place for a name, a phone number, an account or a photo of the people served.
const distributionSchema = new mongoose.Schema({
  quantity: { type: Number, required: true, min: 0 },
  // About how many people were given food.
  peopleServed: { type: Number, required: true, min: 1 },
  // Where it was handed out, e.g. a station or a street corner.
  area: { type: String, required: true, trim: true, maxlength: 100 },
  // The Dhaka day it was handed out, "YYYY-MM-DD" (utils/availability.js).
  distributedOn: { type: String, required: true, match: /^\d{4}-\d{2}-\d{2}$/ },
  by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  at: { type: Date, required: true }
});

// #99 A shortage found after delivery, with the reason it was found late (Round 4).
const shortageEntrySchema = new mongoose.Schema({
  quantity: { type: Number, required: true, min: 0 },
  reason: { type: String, required: true, trim: true, maxlength: 300 },
  note: { type: String, trim: true, maxlength: 500, default: null },
  by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  at: { type: Date, required: true }
});

// #99 Food thrown away from what was still remaining, with a reason (Round 4).
const disposalSchema = new mongoose.Schema({
  quantity: { type: Number, required: true, min: 0 },
  reason: { type: String, enum: DISPOSAL_REASONS, required: true },
  note: { type: String, trim: true, maxlength: 500, default: null },
  by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  at: { type: Date, required: true }
});

const deliverySchema = new mongoose.Schema(
  {
    pickup: { type: mongoose.Schema.Types.ObjectId, ref: "Pickup", required: true, unique: true },
    acceptanceStatus: { type: String, enum: ACCEPTANCE_STATUSES, default: "pending" },
    receipt: { type: receiptSchema, default: null },
    disputes: { type: [disputeSchema], default: [] },
    seedKey: { type: String, unique: true, sparse: true },

    // #99 Food outcomes. Copied from the pickup once, when it is delivered (utils/foodOutcome.js),
    // so the history can be searched by donor or coordinator and stays the same if the food post
    // changes later. All empty until the pickup is delivered.
    coordinator: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    coordinatorType: { type: String, enum: [...COORDINATOR_TYPES, null], default: null },
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    listing: { type: mongoose.Schema.Types.ObjectId, ref: "FoodListing", default: null },
    foodName: { type: String, trim: true, maxlength: 120, default: null },
    deliveredQuantity: { type: Number, min: 0, default: null },
    unit: { type: String, enum: [...UNITS, null], default: null },
    deliveredAt: { type: Date, default: null },
    quantities: { type: quantitiesSchema, default: () => ({}) },
    confirmation: { type: confirmationSchema, default: null },
    // What an outreach group handed out in the street, one entry each time (the amounts add up in
    // quantities.distributed).
    distributions: { type: [distributionSchema], default: [] },
    // Shortages found after delivery, and food thrown away from what was still remaining (Round 4).
    shortages: { type: [shortageEntrySchema], default: [] },
    disposals: { type: [disposalSchema], default: [] },
    // Every change to the outcome: what happened, who did it, when.
    outcomeLog: { type: [outcomeEventSchema], default: [] }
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
  OPEN_DISPUTE_STATUSES,
  DISPOSAL_REASONS,
  OUTCOME_PARTS,
  OUTCOME_EVENTS
});
