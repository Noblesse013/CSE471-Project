import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { MAX_COMMENT, checkReviewForm } from '../lib/reviews.js'

// UI STYLE: every colour, font and spacing of the review box on a completed booking.
const STYLES = {
  // UI STYLE: the white box and its heading.
  box: 'card mt-6 p-5',
  heading: 'text-sm font-semibold text-gray-800',
  // UI STYLE: the star buttons (amber when chosen, grey otherwise).
  stars: 'mt-2 flex gap-1',
  star: 'text-2xl text-gray-300 hover:text-amber-400',
  starOn: 'text-2xl text-amber-500',
  // UI STYLE: comment box, green send button and red error.
  textarea: 'input mt-3',
  button: 'btn btn-primary mt-3',
  error: 'alert alert-error mt-3',
  // UI STYLE: the saved review (amber stars, grey comment).
  savedStars: 'mt-2 text-amber-500',
  comment: 'mt-1 text-sm text-gray-700',
}

// The host's review of a completed booking: the form until it is sent, then the review (#101).
export default function BookingReviewForm({ booking, canWrite }) {
  const [review, setReview] = useState(undefined)
  const [rating, setRating] = useState(0)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState(null)

  // Loads the booking's review, if there is one.
  useEffect(() => {
    let active = true
    api(`/api/bookings/${booking.id}/review`).then(({ data }) => active && setReview(data), () => active && setReview(null))
    return () => { active = false }
  }, [booking.id])

  // Checks and sends the review.
  async function submit(e) {
    e.preventDefault()
    const { error, body } = checkReviewForm({ rating, comment })
    if (error) {
      setMessage(error)
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const { data } = await api(`/api/bookings/${booking.id}/review`, { method: 'POST', body })
      setReview(data)
    } catch (sendError) {
      setMessage(sendError.message)
    } finally {
      setBusy(false)
    }
  }

  if (review === undefined || (!review && !canWrite)) return null
  if (review) {
    return (
      <section className={STYLES.box}>
        <h2 className={STYLES.heading}>Review</h2>
        <p className={STYLES.savedStars} aria-label={`${review.rating} of 5`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</p>
        {review.comment && <p className={STYLES.comment}>{review.comment}</p>}
      </section>
    )
  }
  return (
    <form onSubmit={submit} className={STYLES.box}>
      <h2 className={STYLES.heading}>How was it?</h2>
      <div className={STYLES.stars} role="radiogroup" aria-label="Rating">
        {[1, 2, 3, 4, 5].map((n) => (
          <button key={n} type="button" role="radio" aria-checked={rating === n} aria-label={`${n} stars`} onClick={() => setRating(n)} className={n <= rating ? STYLES.starOn : STYLES.star}>★</button>
        ))}
      </div>
      <textarea rows={3} maxLength={MAX_COMMENT} aria-label="Comment (optional)" value={comment} onChange={(e) => setComment(e.target.value)} className={STYLES.textarea} />
      <button type="submit" disabled={busy} className={STYLES.button}>{busy ? 'Sending…' : 'Send review'}</button>
      {message && <p role="alert" className={STYLES.error}>{message}</p>}
    </form>
  )
}
