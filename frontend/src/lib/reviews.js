// Booking reviews (#101). Must match backend/models/BookingReview.js; the server checks again.
export const MAX_COMMENT = 1000

// "4.3 ★ (3 reviews)", or "No reviews yet".
export function ratingText(rating) {
  if (!rating || !rating.count) return 'No reviews yet'
  return `${rating.average} ★ (${rating.count} ${rating.count === 1 ? 'review' : 'reviews'})`
}

// Checks the review form. -> { error, body } (body is null when there is an error).
export function checkReviewForm({ rating, comment }) {
  const stars = Number(rating)
  if (!Number.isInteger(stars) || stars < 1 || stars > 5) return { error: 'Choose 1 to 5 stars.', body: null }
  const text = String(comment || '').trim()
  if (text.length > MAX_COMMENT) return { error: `At most ${MAX_COMMENT} characters.`, body: null }
  return { error: null, body: text ? { rating: stars, comment: text } : { rating: stars } }
}
