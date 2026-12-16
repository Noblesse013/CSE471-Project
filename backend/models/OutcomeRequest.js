const mongoose = require("mongoose");
const { OUTCOME_PARTS } = require("./Delivery");

// #99 Corrections and destination changes are requests (Round 6). Nothing changes until an admin
// approves them, and the decision is kept with the request.
const REQUEST_TYPES = ["correction", "destination_change"];
const REQUEST_STATUSES = ["pending", "approved", "rejected"];

// The parts a correction may change. "remaining" is never stored, so it isn't a part. Only the
// parts the requester names are stored, so approving a correction leaves every other part alone.
const requestPartsSchema = new mongoose.Schema(
  Object.fromEntries(OUTCOME_PARTS.map((part) => [part, { type: Number, min: 0 }])),
  { _id: false }
);

const decisionSchema = new mongoose.Schema(
  {
    by: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    at: { type: Date, required: true },
    note: { type: String, required: true, trim: true, maxlength: 1000 }
  },
  { _id: false }
);

const outcomeRequestSchema = new mongoose.Schema(
  {
    delivery: { type: mongoose.Schema.Types.ObjectId, ref: "Delivery", required: true, index: true },
    requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    type: { type: String, enum: REQUEST_TYPES, required: true },
    reason: { type: String, required: true, trim: true, maxlength: 1000 },
    // Correction: only the parts that should change, e.g. { accepted: 14, disputed: 1 }.
    parts: { type: requestPartsSchema, default: null },
    // Destination change: where the remaining food should go, and how much of it.
    destinationCoordinator: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    quantity: { type: Number, min: 0, default: null },
    status: { type: String, enum: REQUEST_STATUSES, default: "pending", index: true },
    decision: { type: decisionSchema, default: null }
  },
  { timestamps: true, collection: "outcome_requests" }
);

outcomeRequestSchema.index({ delivery: 1, status: 1, createdAt: -1 });

module.exports = mongoose.model("OutcomeRequest", outcomeRequestSchema);
Object.assign(module.exports, {
  REQUEST_TYPES,
  REQUEST_STATUSES
});
