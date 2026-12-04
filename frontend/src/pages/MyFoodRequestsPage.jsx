import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { NoteBox } from '../components/ContextCard.jsx'
import {
  DashboardPage, FilterSelect, ListPanel, PanelEmpty, PanelNote, PRIMARY_BUTTON, Row, RowActions, RowList, StatTiles,
} from '../components/Dashboard.jsx'
import DietChips from '../components/DietChips.jsx'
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

const COLUMNS = 'md:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_10rem_9rem_8rem]'
const REFRESH_MS = 30000
const suggestedLink = (request) => `/food/requests/${request._id}#suggested-food`

// The approved coordinator's dashboard (/dashboard/coordinator): their food requests (#26).
export default function MyFoodRequestsPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')

  const loadRequests = useCallback(() => api('/api/food-requests/mine').then(
    ({ data }) => { setRequests(data); setError('') },
    (loadError) => setError(loadError.message),
  ), [])

  // First load, then every REFRESH_MS while the page is visible, so newly posted food shows up.
  useEffect(() => {
    loadRequests()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadRequests()
    }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') loadRequests() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [loadRequests])

  const count = (statuses) => (requests || []).filter((r) => statuses.includes(r.status)).length
  // #27 Requests that have food waiting for them right now, best match first.
  const withFood = (requests || [])
    .filter((r) => r.suggestions && r.suggestions.count > 0)
    .sort((a, b) => b.suggestions.best.score - a.suggestions.best.score)
  const shown = (requests || []).filter((r) => filter === 'all' || TILES.find((t) => t.key === filter).statuses.includes(r.status))

  return (
    <DashboardPage
      eyebrow="Coordinator dashboard"
      title={`Hello, ${user.name}`}
      subtitle="Ask for food for the people you serve, and follow each request. All times are Dhaka time (BST)."
      actions={<Link to="/food/requests/new" className={PRIMARY_BUTTON}>Request food</Link>}
    >
      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your requests">{error}</NoteBox></div>}

      {withFood.length > 0 && (
        <section aria-labelledby="food-available" className="mt-6 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
          <h2 id="food-available" className="font-semibold text-emerald-950">
            🍲 Food is available now for {withFood.length === 1 ? '1 of your requests' : `${withFood.length} of your requests`}
          </h2>
          <ul className="mt-2 space-y-1.5 text-sm text-emerald-900">
            {withFood.slice(0, 3).map((r) => (
              <li key={r._id} className="flex flex-wrap items-baseline gap-x-2">
                <span>
                  <strong>{r.suggestions.best.title}</strong>, {r.suggestions.best.distanceKm < 1 ? r.suggestions.best.distanceKm.toFixed(2) : r.suggestions.best.distanceKm.toFixed(1)} km away
                  {r.suggestions.best.coversNeed && ', enough for all you need'}
                  {' '}for your {formatQuantity(r.quantity, r.unit, units)} request
                  {r.suggestions.count > 1 && ` (+${r.suggestions.count - 1} more)`}
                </span>
                <Link to={suggestedLink(r)} className="font-medium text-emerald-800 underline hover:text-emerald-950">See suggestions →</Link>
              </li>
            ))}
          </ul>
          {withFood.length > 3 && <p className="mt-1 text-xs text-emerald-800">…and {withFood.length - 3} more below.</p>}
        </section>
      )}

      <StatTiles tiles={TILES.map((tile) => ({ ...tile, value: requests ? count(tile.statuses) : null }))} />

      <ListPanel
        title="My food requests"
        shown={requests ? shown.length : null}
        controls={<FilterSelect value={filter} onChange={setFilter} options={FILTERS} />}
      >
        {!requests && !error && <PanelNote>Loading…</PanelNote>}
        {requests && requests.length === 0 && (
          <PanelEmpty title="No requests yet">Request food and donors&apos; surplus that fits will be suggested to you.</PanelEmpty>
        )}
        {requests && requests.length > 0 && shown.length === 0 && <PanelNote>No requests with this status.</PanelNote>}

        {shown.length > 0 && (
          <RowList columns={COLUMNS} headings={['Amount', 'Dietary needs', 'Deliver to', 'Needed by', 'Status', 'Actions']}>
            {shown.map((request) => (
              <Row key={request._id} columns={COLUMNS}>
                <span>
                  <span className="block font-semibold text-gray-900">{formatQuantity(request.quantity, request.unit, units)}</span>
                  {request.suggestions && (request.suggestions.count > 0 ? (
                    <Link to={suggestedLink(request)} className="mt-1 inline-block rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800 hover:bg-emerald-200">
                      🍲 {request.suggestions.count} food {request.suggestions.count === 1 ? 'match' : 'matches'}
                    </Link>
                  ) : (
                    <span className="mt-1 block text-xs text-gray-500">No matching food yet</span>
                  ))}
                </span>
                <DietChips tags={request.dietaryNeeds} />
                <span className="truncate text-gray-700" title={request.location.address}>{request.location.address}</span>
                <span className="text-gray-700">{formatDhaka(request.deadline, SHORT)}</span>
                <span><StatusBadge status={request.status} styles={REQUEST_STATUS_STYLES} /></span>
                <RowActions>
                  {request.suggestions && request.suggestions.count > 0 ? (
                    <Link to={suggestedLink(request)} className="font-medium text-emerald-700 hover:underline">Reserve food →</Link>
                  ) : (
                    <Link to={`/food/requests/${request._id}`} className="font-medium text-emerald-700 hover:underline">View details →</Link>
                  )}
                  {request.status === 'pending' && (
                    <Link to={`/food/requests/${request._id}/edit`} className="text-emerald-700 hover:underline">Edit</Link>
                  )}
                </RowActions>
              </Row>
            ))}
          </RowList>
        )}
      </ListPanel>
    </DashboardPage>
  )
}
