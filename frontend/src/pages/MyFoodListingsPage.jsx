import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { NoteBox } from '../components/ContextCard.jsx'
import DietChips from '../components/DietChips.jsx'
import PageHeading from '../components/PageHeading.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { LISTING_STATUS_STYLES, formatQuantity, useFoodUnits } from '../lib/food.js'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }

// /food/mine: a donor's (or host's) surplus food posts, and how much coordinators reserved (#24, #28).
export default function MyFoodListingsPage() {
  const { units } = useFoodUnits()
  const [listings, setListings] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api('/api/food-listings/mine').then(
      ({ data }) => active && setListings(data),
      (loadError) => active && setError(loadError.message),
    )
    return () => { active = false }
  }, [])

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <PageHeading
        eyebrow="Surplus food · Food posts"
        title="My food posts"
        subtitle="See how much of your food coordinators have reserved. All times are Dhaka time (BST)."
      >
        <Link to="/food/new" className="rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800">
          Post surplus food
        </Link>
      </PageHeading>

      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your posts">{error}</NoteBox></div>}
      {!listings && !error && <p className="mt-6 text-sm text-gray-500">Loading…</p>}
      {listings && listings.length === 0 && (
        <div className="mt-6 rounded-xl border border-gray-200 bg-white px-5 py-10 text-center shadow-sm">
          <p className="font-medium text-gray-900">No food posts yet</p>
          <p className="mt-1 text-sm text-gray-600">Post extra food and coordinators nearby can reserve it.</p>
        </div>
      )}

      {listings && listings.length > 0 && (
        <ul className="mt-6 grid gap-4 md:grid-cols-2">
          {listings.map((post) => {
            const percent = post.quantity > 0 ? Math.min(100, Math.round((post.reservedQuantity / post.quantity) * 100)) : 0
            return (
              <li key={post._id} className="rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <h2 className="font-semibold text-gray-900">{post.title}</h2>
                  <StatusBadge status={post.status} styles={LISTING_STATUS_STYLES} />
                </div>
                <div className="mt-3">
                  <div
                    className="h-2 overflow-hidden rounded-full bg-gray-100"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={percent}
                    aria-label={`Share of ${post.title} reserved`}
                  >
                    <div className="h-full bg-emerald-600" style={{ width: `${percent}%` }} />
                  </div>
                  <p className="mt-1 text-sm text-gray-700">
                    <strong>{formatQuantity(post.reservedQuantity, post.unit, units)}</strong> of{' '}
                    {formatQuantity(post.quantity, post.unit, units)} reserved
                    {post.remainingQuantity > 0 && ` · ${formatQuantity(post.remainingQuantity, post.unit, units)} left`}
                  </p>
                </div>
                <dl className="mt-3 space-y-1 text-sm text-gray-600">
                  <div><dt className="sr-only">Pickup window</dt><dd>{formatDhaka(post.pickupStart, TIME)} – {formatDhaka(post.pickupEnd, TIME)}</dd></div>
                  <div><dt className="sr-only">Pickup address</dt><dd>{post.pickupLocation.address}</dd></div>
                </dl>
                <div className="mt-3"><DietChips tags={post.dietaryTags} empty="No diet tags" /></div>
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
