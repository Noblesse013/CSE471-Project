import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { ratingText } from '../lib/reviews.js'

// UI STYLE: every colour, font and spacing of the reviews section on a provider profile.
const STYLES = {
  // UI STYLE: the white section box, its heading row and the amber average.
  section: 'mt-8 rounded-lg border border-gray-200 bg-white p-4',
  header: 'flex flex-wrap items-baseline justify-between gap-2',
  heading: 'font-semibold text-gray-900',
  average: 'text-sm font-medium text-amber-700',
  // UI STYLE: the list of reviews, separated by thin lines.
  list: 'mt-3 divide-y divide-gray-100',
  item: 'py-3 text-sm',
  stars: 'text-amber-500',
  comment: 'mt-1 text-gray-700',
  // UI STYLE: grey name, date and empty text.
  muted: 'text-xs text-gray-500',
}

// Reviews from hosts who completed a booking with this provider, newest first (#101).
export default function ProviderReviews({ providerId }) {
  const [data, setData] = useState(null)

  // Loads the provider's reviews; shows nothing if they can't be loaded.
  useEffect(() => {
    let active = true
    api(`/api/providers/${providerId}/reviews`).then(({ data: loaded }) => active && setData(loaded), () => active && setData(null))
    return () => { active = false }
  }, [providerId])

  if (!data) return null
  return (
    <section aria-label="Reviews" className={STYLES.section}>
      <div className={STYLES.header}>
        <h2 className={STYLES.heading}>Reviews</h2>
        <span className={STYLES.average}>{ratingText(data.rating)}</span>
      </div>
      <ul className={STYLES.list}>
        {data.reviews.map((review) => (
          <li key={review.id} className={STYLES.item}>
            <span className={STYLES.stars} aria-label={`${review.rating} of 5`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
            {review.comment && <p className={STYLES.comment}>{review.comment}</p>}
            <p className={STYLES.muted}>{review.host ? review.host.name : 'A host'} · {formatDhaka(review.createdAt, { dateStyle: 'medium' })}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
