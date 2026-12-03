import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { NoteBox } from '../components/ContextCard.jsx'
import DietChips from '../components/DietChips.jsx'
import PageHeading from '../components/PageHeading.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { REQUEST_STATUS_STYLES, formatQuantity, useFoodUnits } from '../lib/food.js'

const SHORT = { dateStyle: 'medium', timeStyle: 'short' }

// The count tiles along the top, like the Pickup Dashboard mockup.
const TILES = [
  { key: 'pending', label: 'Waiting for food', hint: 'Can still be edited', statuses: ['pending'], tone: 'text-amber-700' },
  { key: 'matched', label: 'Food reserved', hint: 'A donor’s food is held for you', statuses: ['matched'], tone: 'text-emerald-700' },
  { key: 'fulfilled', label: 'Fulfilled', hint: 'Food delivered', statuses: ['fulfilled'], tone: 'text-gray-900' },
  { key: 'closed', label: 'Closed', hint: 'Cancelled or past the deadline', statuses: ['cancelled', 'expired'], tone: 'text-gray-900' },
]

const FILTERS = [
  { value: 'all', label: 'All requests' },
  ...TILES.map((tile) => ({ value: tile.key, label: tile.label })),
]

// /food/requests: an approved coordinator's food requests (#26).
export default function MyFoodRequestsPage() {
  const { units } = useFoodUnits()
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')

  useEffect(() => {
    let active = true
    api('/api/food-requests/mine').then(
      ({ data }) => active && setRequests(data),
      (loadError) => active && setError(loadError.message),
    )
    return () => { active = false }
  }, [])

  const count = (statuses) => (requests || []).filter((r) => statuses.includes(r.status)).length
  const shown = (requests || []).filter((r) => filter === 'all' || TILES.find((t) => t.key === filter).statuses.includes(r.status))

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <PageHeading
        eyebrow="Surplus food · Food requests"
        title="My food requests"
        subtitle="Ask for food for the people you serve, and follow each request. All times are Dhaka time (BST)."
      >
        <Link to="/food/requests/new" className="rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800">
          Request food
        </Link>
      </PageHeading>

      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your requests">{error}</NoteBox></div>}

      <dl className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
        {TILES.map((tile) => (
          <div key={tile.key} className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
            <dt className="text-sm text-gray-600">{tile.label}</dt>
            <dd className={`text-2xl font-semibold ${tile.tone}`}>{requests ? count(tile.statuses) : '–'}</dd>
            <dd className="text-xs text-gray-500">{tile.hint}</dd>
          </div>
        ))}
      </dl>

      <section className="mt-8 rounded-xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-5 py-4">
          <h2 className="text-lg font-semibold text-gray-900">
            Requests {requests && <span className="ml-1 text-sm font-normal text-gray-500">{shown.length} shown</span>}
          </h2>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            Show
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm"
            >
              {FILTERS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
            </select>
          </label>
        </div>

        {!requests && !error && <p className="px-5 py-6 text-sm text-gray-500">Loading…</p>}
        {requests && requests.length === 0 && (
          <div className="px-5 py-10 text-center">
            <p className="font-medium text-gray-900">No requests yet</p>
            <p className="mt-1 text-sm text-gray-600">Request food and donors&apos; surplus that fits will be suggested to you.</p>
          </div>
        )}
        {requests && requests.length > 0 && shown.length === 0 && (
          <p className="px-5 py-6 text-sm text-gray-500">No requests with this status.</p>
        )}

        {shown.length > 0 && (
          <ul className="divide-y divide-gray-100">
            <li className="hidden grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_10rem_9rem_7rem] gap-4 px-5 py-2 text-xs font-medium text-gray-500 md:grid">
              <span>Amount</span><span>Dietary needs</span><span>Deliver to</span><span>Needed by</span><span>Status</span><span>Actions</span>
            </li>
            {shown.map((request) => (
              <li
                key={request._id}
                className="grid gap-2 px-5 py-4 text-sm md:grid-cols-[8rem_minmax(0,1fr)_minmax(0,1fr)_10rem_9rem_7rem] md:items-center md:gap-4"
              >
                <span className="font-semibold text-gray-900">{formatQuantity(request.quantity, request.unit, units)}</span>
                <DietChips tags={request.dietaryNeeds} />
                <span className="truncate text-gray-700" title={request.location.address}>{request.location.address}</span>
                <span className="text-gray-700">{formatDhaka(request.deadline, SHORT)}</span>
                <span><StatusBadge status={request.status} styles={REQUEST_STATUS_STYLES} /></span>
                <span className="flex gap-3 md:flex-col md:gap-1">
                  <Link to={`/food/requests/${request._id}`} className="font-medium text-emerald-700 hover:underline">View details →</Link>
                  {request.status === 'pending' && (
                    <Link to={`/food/requests/${request._id}/edit`} className="text-emerald-700 hover:underline">Edit</Link>
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
