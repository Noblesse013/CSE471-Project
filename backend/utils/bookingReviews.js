// Booking reviews (#101 phase D): the JSON view, a provider's reviews and its average rating.
const BookingReview = require("../models/BookingReview");

// The JSON for one review; the host shows by first name only.
function reviewView(review) {
  const host = review.host && review.host.name ? { name: review.host.name.split(" ")[0] } : null;
  return { id: String(review._id), booking: String(review.booking), rating: review.rating, comment: review.comment, host, createdAt: review.createdAt };
}

// { average, count } for a provider; average is rounded to one decimal, null without reviews.
async function ratingFor(providerId) {
  const [row] = await BookingReview.aggregate([
    { $match: { provider: providerId } },
    { $group: { _id: null, average: { $avg: "$rating" }, count: { $sum: 1 } } }
  ]);
  return row ? { average: Math.round(row.average * 10) / 10, count: row.count } : { average: null, count: 0 };
}

// { average, count } for many providers at once, as a Map keyed by the provider id string; a
// provider without reviews is missing from it. One query, for the vendor cards in a search.
async function ratingsFor(providerIds) {
  if (!providerIds.length) return new Map();
  const rows = await BookingReview.aggregate([
    { $match: { provider: { $in: providerIds } } },
    { $group: { _id: "$provider", average: { $avg: "$rating" }, count: { $sum: 1 } } }
  ]);
  return new Map(rows.map((row) => [String(row._id), { average: Math.round(row.average * 10) / 10, count: row.count }]));
}

// A provider's reviews, newest first (at most 100).
async function reviewsFor(providerId) {
  const reviews = await BookingReview.find({ provider: providerId }).sort({ createdAt: -1 }).limit(100).populate("host", "name").lean();
  return reviews.map(reviewView);
}

module.exports = { reviewView, ratingFor, ratingsFor, reviewsFor };
