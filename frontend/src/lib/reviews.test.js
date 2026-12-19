// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { checkReviewForm, ratingText } from './reviews.js'

test('rating text', () => {
  assert.equal(ratingText({ average: null, count: 0 }), 'No reviews yet')
  assert.equal(ratingText({ average: 4.3, count: 3 }), '4.3 ★ (3 reviews)')
  assert.equal(ratingText({ average: 5, count: 1 }), '5 ★ (1 review)')
})

test('the review form needs 1 to 5 stars and a short comment', () => {
  assert.deepEqual(checkReviewForm({ rating: '4', comment: ' Nice ' }).body, { rating: 4, comment: 'Nice' })
  assert.deepEqual(checkReviewForm({ rating: 5, comment: '' }).body, { rating: 5 })
  for (const rating of ['', 0, 6, 4.5]) assert.equal(checkReviewForm({ rating }).body, null)
  assert.ok(checkReviewForm({ rating: 3, comment: 'x'.repeat(1001) }).error)
})
