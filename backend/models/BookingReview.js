const mongoose = require("mongoose");

// A host's review of a completed booking (#101 phase D). One per booking (unique index); never
// deleted. rating is a whole number from 1 to 5.
const MIN_RATING = 1;
const MAX_RATING = 5;
const MAX_COMMENT = 1000;

const bookingReviewSchema = new mongoose.Schema(
  {
    booking: { type: mongoose.Schema.Types.ObjectId, ref: "Booking", required: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "Provider", required: true },
    host: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    rating: { type: Number, required: true, min: MIN_RATING, max: MAX_RATING, validate: Number.isInteger },
    comment: { type: String, trim: true, maxlength: MAX_COMMENT, default: "" }
  },
  { timestamps: true, collection: "booking_reviews" }
);

bookingReviewSchema.index({ booking: 1 }, { unique: true });
bookingReviewSchema.index({ provider: 1, createdAt: -1 });

module.exports = mongoose.model("BookingReview", bookingReviewSchema);
Object.assign(module.exports, { MIN_RATING, MAX_RATING, MAX_COMMENT });
