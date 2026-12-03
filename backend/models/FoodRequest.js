// #26 Food requests: an approved coordinator (orphanage or street outreach) asks for food.
const mongoose = require("mongoose");
const { UNITS } = require("../utils/units");
const { DIETARY_TAGS } = require("../utils/dietaryTags");
const { locationSchema } = require("../utils/location");

// Stored statuses. "expired" is never stored: an open request counts as expired as soon as its
// deadline passes (see isExpired), the same "check when reading" idea as food posts (#24).
//   pending   -> waiting for food; the only status that can be edited or cancelled
//   matched   -> some food is reserved for it (#28)
//   fulfilled -> the food arrived (set by the pickup flow in Module 2)
//   cancelled -> the coordinator cancelled it
const REQUEST_STATUSES = ["pending", "matched", "fulfilled", "cancelled"];
// Requests that still need food, if their deadline hasn't passed.
const OPEN_STATUSES = ["pending", "matched"];
// Every status the API can show, including the computed one.
const SHOWN_STATUSES = [...REQUEST_STATUSES, "expired"];

// How far ahead a request can be made. Food is perishable; a month covers planned needs.
const MAX_DEADLINE_DAYS = 30;

const foodRequestSchema = new mongoose.Schema(
  {
    coordinator: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, enum: UNITS, required: true },
    // #28 How much is reserved for it so far, in this request's unit. Never more than quantity.
    reservedQuantity: { type: Number, default: 0, min: 0 },
    // Every tag here must be on a food post for it to match (#27). Same list as food posts.
    dietaryNeeds: { type: [{ type: String, enum: DIETARY_TAGS }], default: [] },
    location: { type: locationSchema, required: true },
    // The food is needed before this moment.
    deadline: { type: Date, required: true },
    peopleToServe: { type: Number, min: 1, default: null },
    notes: { type: String, trim: true, maxlength: 500, default: "" },
    status: { type: String, enum: REQUEST_STATUSES, default: "pending" },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, maxlength: 300, default: "" }
  },
  // optimisticConcurrency: a save fails if another request changed it after it was read.
  { timestamps: true, collection: "food_requests", optimisticConcurrency: true }
);

foodRequestSchema.index({ status: 1, deadline: 1 });

// The ONE expiry rule for requests, used by the list, matching (#27) and reservations (#28).
function isExpired(request, now = new Date()) {
  return OPEN_STATUSES.includes(request.status) && request.deadline <= now;
}

// The status to show: the stored one, or "expired" once the deadline has passed.
function shownStatus(request, now = new Date()) {
  return isExpired(request, now) ? "expired" : request.status;
}

module.exports = mongoose.model("FoodRequest", foodRequestSchema);
Object.assign(module.exports, {
  REQUEST_STATUSES,
  OPEN_STATUSES,
  SHOWN_STATUSES,
  MAX_DEADLINE_DAYS,
  isExpired,
  shownStatus
});
