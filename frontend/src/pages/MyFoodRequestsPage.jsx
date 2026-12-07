import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { NoteBox } from '../components/ContextCard.jsx'
import {
  DashboardPage, FilterSelect, ListPanel, PanelEmpty, PanelNote, PRIMARY_BUTTON, Row, RowActions, RowList, StatTiles,
} from '../components/Dashboard.jsx'
import DietChips from '../components/DietChips.jsx'
import MyCollectors from '../components/MyCollectors.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import {
  DEADLINE_SOON_MS, PICKUP_SOON_MS, REQUEST_STATUS_STYLES, formatQuantity, timeLeftLabel, useFoodUnits,
} from '../lib/food.js'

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

// #85 The pickup counts beside the request counts, like the Pickup Dashboard mockup.
const ACTIVE_PICKUP_STATUSES = ['assigned', 'collected', 'in_transit']
const PICKUP_TILES = [
  { key: 'active', label: 'Active pickups', hint: 'Assigned or on the way', tone: 'text-emerald-700', match: (pickup) => ACTIVE_PICKUP_STATUSES.includes(pickup.status) },
  { key: 'delayed', label: 'Delayed', hint: 'Revised ETA shared', tone: 'text-amber-700', match: (pickup) => Boolean(pickup.revisedArrivalTime) && ACTIVE_PICKUP_STATUSES.includes(pickup.status) },
  { key: 'late', label: 'Late', hint: 'Window ended, not collected', tone: 'text-red-700', match: (pickup) => pickup.late },
  { key: 'cancelled', label: 'Cancelled', hint: 'Pickup called off', tone: 'text-gray-900', match: (pickup) => pickup.status === 'cancelled' },
]

const COLUMNS = 'md:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_10rem_9rem_8rem]'
const MATCH_COLUMNS = 'md:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_8rem_minmax(0,1.1fr)_7rem]'
const REFRESH_MS = 30000
const suggestedLink = (request) => `/food/requests/${request._id}#suggested-food`

// The approved coordinator's dashboard (/dashboard/coordinator): their food requests (#26).
export default function MyFoodRequestsPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [requests, setRequests] = useState(null)
  const [pickups, setPickups] = useState(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  // When the data was last loaded; "ends in 45 min" warnings count from here.
  const [now, setNow] = useState(() => Date.now())

  const loadData = useCallback(() => Promise.all([
    api('/api/food-requests/mine'),
    api('/api/pickups'),
  ]).then(
    ([{ data: requestData }, { data: pickupData }]) => {
      setRequests(requestData)
      setPickups(pickupData)
      setError('')
      setNow(Date.now())
    },
    (loadError) => setError(loadError.message),
  ), [])

  // First load, then every REFRESH_MS while the page is visible, so newly posted food shows up.
  useEffect(() => {
    loadData()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadData()
    }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') loadData() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [loadData])

  const count = (statuses) => (requests || []).filter((r) => statuses.includes(r.status)).length
  // #27 Requests that have food waiting for them right now, best match first.
  const withFood = (requests || [])
    .filter((r) => r.suggestions && r.suggestions.count > 0)
    .sort((a, b) => b.suggestions.best.score - a.suggestions.best.score)
  const shown = (requests || []).filter((r) => filter === 'all' || TILES.find((t) => t.key === filter).statuses.includes(r.status))
  // #27 Every suggested post for every waiting request, best match first (the server sends the top 5 per request).
  const matchRows = withFood
    .flatMap((request) => (request.suggestions.top || []).map((match) => ({ match, request })))
    .sort((a, b) => b.match.score - a.match.score)
  const notListed = withFood.reduce((sum, r) => sum + r.suggestions.count - (r.suggestions.top || []).length, 0)
  return (
    <DashboardPage
      eyebrow="Coordinator dashboard"
      title={`Hello, ${user.name}`}
      subtitle="Ask for food for the people you serve, and follow each request. All times are Dhaka time (BST)."
      actions={<Link to="/food/requests/new" className={PRIMARY_BUTTON}>Request food</Link>}
    >
      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your dashboard">{error}</NoteBox></div>}

      {withFood.length > 0 && (
        <a href="#matching-food" className="mt-6 block rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-3 font-semibold text-emerald-950 hover:bg-emerald-100">
          🍲 Donors have food that fits {withFood.length === 1 ? 'your request' : `${withFood.length} of your requests`}. Reserve it below before someone else does ↓
        </a>
      )}

      <StatTiles tiles={TILES.map((tile) => ({ ...tile, value: requests ? count(tile.statuses) : null }))} />

      <div className="mt-10">
        <h2 className="text-lg font-semibold text-gray-900">Pickup status</h2>
        <p className="text-sm text-gray-600">Live status of the pickups you arranged for your requests.</p>
        <StatTiles tiles={PICKUP_TILES.map((tile) => ({
          ...tile,
          value: pickups ? pickups.filter(tile.match).length : null,
        }))} />
      </div>

      {/* #27 The food that matches this coordinator's requests, so they can reserve it from here. */}
      <div id="matching-food" className="scroll-mt-6">
        <ListPanel title="Suggested food for you" shown={requests ? matchRows.length : null}>
          {!requests && !error && <PanelNote>Loading…</PanelNote>}
          {requests && matchRows.length === 0 && (
            <PanelNote>
              Nothing fits your requests yet. As soon as a donor posts food that suits your diet, amount, area and
              deadline, it appears here, best fit first.
            </PanelNote>
          )}
          {matchRows.length > 0 && (
            <RowList columns={MATCH_COLUMNS} headings={['Food', 'For your request', 'Match', 'Pickup', 'Actions']}>
              {matchRows.map(({ match, request }) => {
                const startsIn = new Date(match.pickupStart) - now
                const endsIn = new Date(match.pickupEnd) - now
                return (
                  <Row key={`${request._id}-${match.listingId}`} columns={MATCH_COLUMNS}>
                    <span className="min-w-0">
                      <span className="block font-semibold text-gray-900">{match.title}</span>
                      <span className="block text-gray-600">{formatQuantity(match.availableQuantity, request.unit, units)} available</span>
                      <span className="block truncate text-xs text-gray-500" title={match.address}>{match.address}</span>
                    </span>
                    <span>
                      <span className="block text-gray-800">{formatQuantity(request.quantity, request.unit, units)}</span>
                      <span className="block text-xs text-gray-500">needed by {formatDhaka(request.deadline, SHORT)}</span>
                      {match.coversNeed && (
                        <span className="mt-1 inline-block whitespace-nowrap rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">✓ Enough for all of it</span>
                      )}
                    </span>
                    <span>
                      <span className="block font-semibold text-gray-900">{Math.round(match.score)}<span className="text-xs font-normal text-gray-500"> / 100</span></span>
                      <span className="block text-xs text-gray-600">{match.distanceKm < 1 ? match.distanceKm.toFixed(2) : match.distanceKm.toFixed(1)} km away</span>
                    </span>
                    <span>
                      <span className="block text-gray-700">{formatDhaka(match.pickupStart, SHORT)} – {formatDhaka(match.pickupEnd, SHORT)}</span>
                      {startsIn > 0 ? (
                        <span className="mt-1 block text-xs text-gray-500">Starts in {timeLeftLabel(startsIn)}</span>
                      ) : endsIn <= PICKUP_SOON_MS ? (
                        <span className="mt-1 inline-block whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">⏰ Ends in {timeLeftLabel(endsIn)}</span>
                      ) : (
                        <span className="mt-1 block text-xs text-emerald-700">Open now · ends in {timeLeftLabel(endsIn)}</span>
                      )}
                    </span>
                    <RowActions>
                      <Link to={suggestedLink(request)} className="font-medium text-emerald-700 hover:underline">Reserve →</Link>
                    </RowActions>
                  </Row>
                )
              })}
            </RowList>
          )}
          {notListed > 0 && <PanelNote>{notListed} more {notListed === 1 ? 'match is' : 'matches are'} on the requests&apos; own pages.</PanelNote>}
        </ListPanel>
      </div>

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
                <span>
                  <span className="block text-gray-700">{formatDhaka(request.deadline, SHORT)}</span>
                  {['pending', 'matched'].includes(request.status) && (() => {
                    const left = new Date(request.deadline) - now
                    if (left <= 0 || left > DEADLINE_SOON_MS) return null
                    const urgent = left <= 3 * 60 * 60 * 1000
                    return (
                      <span className={`mt-1 inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${urgent ? 'bg-red-100 text-red-700' : 'bg-amber-100 text-amber-800'}`}>
                        ⏰ Needed in {timeLeftLabel(left)}
                      </span>
                    )
                  })()}
                </span>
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

      <MyCollectors />
    </DashboardPage>
  )
}
