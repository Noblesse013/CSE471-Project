// #24 Surplus food posts: extra food a donor (or a host, from their own event) gives away.
const mongoose = require("mongoose");
const { UNITS } = require("../utils/units");
const { DIETARY_TAGS } = require("../utils/dietaryTags");
const { locationSchema } = require("../utils/location");

// Stored statuses. "expired" is never stored: a post counts as expired as soon as its pickup
// window ends (see isExpired), so it is always right without a background job.
const LISTING_STATUSES = ["open", "partially_reserved", "reserved", "cancelled"];
// Statuses a post can still be reserved, edited or cancelled in (if it hasn't expired).
const ACTIVE_STATUSES = ["open", "partially_reserved"];
// Every status the API can show, including the computed one.
const SHOWN_STATUSES = [...LISTING_STATUSES, "expired"];

const MAX_PICKUP_WINDOW_HOURS = 72;

const foodListingSchema = new mongoose.Schema(
  {
    donor: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    // Set when the food comes from one of the host's events (#14). Event reports use it later.
    eventId: { type: mongoose.Schema.Types.ObjectId, ref: "Event", default: null },
    // #25: the id the form made when it opened. A retry or a double-click sends the same id,
    // so the unique index below keeps it to one post.
    clientRequestId: { type: String, trim: true, maxlength: 100, default: null },
    title: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 500, default: "" },
    quantity: { type: Number, required: true, min: 0 },
    unit: { type: String, enum: UNITS, required: true },
    // Goes down as coordinators reserve food (#28). Starts equal to quantity.
    remainingQuantity: { type: Number, required: true, min: 0 },
    dietaryTags: { type: [{ type: String, enum: DIETARY_TAGS }], default: [] },
    pickupLocation: { type: locationSchema, required: true },
    pickupStart: { type: Date, required: true },
    pickupEnd: { type: Date, required: true },
    status: { type: String, enum: LISTING_STATUSES, default: "open" },
    cancelledAt: { type: Date, default: null },
    cancelReason: { type: String, trim: true, maxlength: 300, default: "" },
    // Set when the donor deletes a post someone reserved, after its pickup window ended. The post
    // leaves the donor's list, but the record stays: reservations, pickups and the food's history
    // still point to it. A post nobody reserved is deleted for real instead.
    hiddenAt: { type: Date, default: null }
  },
  // optimisticConcurrency: a save fails if another request changed the post after it was read.
  { timestamps: true, collection: "food_listings", optimisticConcurrency: true }
);

foodListingSchema.index({ status: 1, pickupEnd: 1 });
// #25 Double-click protection: one form submission id can only make one post per donor.
// The partial filter leaves posts without an id (older clients, tests) out of the index.
foodListingSchema.index(
  { donor: 1, clientRequestId: 1 },
  { unique: true, partialFilterExpression: { clientRequestId: { $type: "string" } } }
);

// The ONE expiry rule, used by the list, matching (#27) and reservations (#28).
function isExpired(listing, now = new Date()) {
  return ACTIVE_STATUSES.includes(listing.status) && listing.pickupEnd <= now;
}

// The status to show: the stored one, or "expired" once the pickup window has ended.
function shownStatus(listing, now = new Date()) {
  return isExpired(listing, now) ? "expired" : listing.status;
}

// True while nobody has reserved any of the food yet.
function nothingReserved(listing) {
  return listing.remainingQuantity === listing.quantity;
}

module.exports = mongoose.model("FoodListing", foodListingSchema);
Object.assign(module.exports, {
  LISTING_STATUSES,
  ACTIVE_STATUSES,
  SHOWN_STATUSES,
  MAX_PICKUP_WINDOW_HOURS,
  isExpired,
  shownStatus,
  nothingReserved
});
