import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { BentoGrid, BigTile, Strip, Tile } from '../components/Bento.jsx'
import { NoteBox } from '../components/ContextCard.jsx'
import {
  DashboardPage, FilterSelect, ListPanel, PanelEmpty, PanelNote, PRIMARY_BUTTON, Row, RowActions, RowList,
} from '../components/Dashboard.jsx'
import DietChips from '../components/DietChips.jsx'
import MyCollectors from '../components/MyCollectors.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { coordinatorBento, coordinatorTodos } from '../lib/dashboards.js'
import { formatDhaka } from '../lib/events.js'
import {
  DEADLINE_SOON_MS, REQUEST_STATUS_STYLES, formatQuantity, timeLeftLabel, useFoodUnits,
} from '../lib/food.js'

const SHORT = { dateStyle: 'medium', timeStyle: 'short' }

// The request statuses, for the summary line and the list's filter.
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

const TODO_TONES = {
  red: 'bg-red-500',
  amber: 'bg-amber-500',
  emerald: 'bg-emerald-600',
}
const TODO_LIMIT = 6

const COLUMNS = 'md:grid-cols-[10rem_minmax(0,1fr)_minmax(0,1fr)_10rem_9rem_8rem]'
const REFRESH_MS = 30000
const suggestedLink = (request) => `/food/requests/${request._id}#suggested-food`

// The approved coordinator's dashboard (/dashboard/coordinator): their food requests (#26).
export default function MyFoodRequestsPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [requests, setRequests] = useState(null)
  const [pickups, setPickups] = useState(null)
  const [reservations, setReservations] = useState(null)
  const [collectors, setCollectors] = useState(null)
  const [showAllTodos, setShowAllTodos] = useState(false)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState('all')
  // When the data was last loaded; "ends in 45 min" warnings count from here.
  const [now, setNow] = useState(() => Date.now())

  const loadData = useCallback(() => Promise.all([
    api('/api/food-requests/mine'),
    api('/api/pickups'),
    api('/api/reservations/mine'),
    api('/api/collectors/mine'),
  ]).then(
    ([{ data: requestData }, { data: pickupData }, { data: reservationData }, { data: collectorData }]) => {
      setCollectors(collectorData)
      setRequests(requestData)
      setPickups(pickupData)
      setReservations(reservationData)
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

  const shown = (requests || []).filter((r) => filter === 'all' || TILES.find((t) => t.key === filter).statuses.includes(r.status))
  const loaded = Boolean(requests && pickups && reservations)
  const todos = loaded ? coordinatorTodos({ requests, reservations, pickups }) : []
  const todosShown = showAllTodos ? todos : todos.slice(0, TODO_LIMIT)
  const bento = loaded && collectors ? coordinatorBento({ pickups, requests, collectors, now }) : null
  return (
    <DashboardPage
      eyebrow="Coordinator dashboard"
      title={`Hello, ${user.name}`}
      subtitle="Ask for food for the people you serve, and follow each request. All times are Dhaka time (BST)."
      actions={<Link to="/food/requests/new" className={PRIMARY_BUTTON}>Request food</Link>}
    >
      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your dashboard">{error}</NoteBox></div>}

      <Bento bento={bento} />

      {/* What needs the coordinator now, most urgent first, each with one button. */}
      <ListPanel title="To do" shown={loaded ? todos.length : null}>
        {!loaded && !error && <PanelNote>Loading…</PanelNote>}
        {loaded && todos.length === 0 && (
          <PanelEmpty title="You're all caught up">
            New food that fits your requests, pickups to arrange and late collectors will show up here.
          </PanelEmpty>
        )}
        {todos.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {todosShown.map((todo) => (
              <li key={todo.key} className="flex flex-wrap items-center gap-3 px-5 py-3 sm:flex-nowrap">
                <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${TODO_TONES[todo.tone]}`} />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-900">{todo.title}</span>
                  <span className="block truncate text-xs text-gray-600">{todo.detail}</span>
                </span>
                <Link
                  to={todo.to}
                  className="w-full shrink-0 rounded-md bg-emerald-700 px-4 py-2 text-center text-sm font-medium text-white hover:bg-emerald-800 sm:w-auto"
                >
                  {todo.action}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {todos.length > TODO_LIMIT && (
          <div className="border-t border-gray-100 px-5 py-3">
            <button type="button" onClick={() => setShowAllTodos((all) => !all)} className="text-sm font-medium text-emerald-700 hover:underline">
              {showAllTodos ? 'Show fewer' : `Show all ${todos.length}`}
            </button>
          </div>
        )}
      </ListPanel>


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

// The bento box at the top. Today's pickups is the biggest because it matters most; late pickups
// turn amber only when there are some.
function Bento({ bento }) {
  const n = (value) => (bento ? value : '–')
  return (
    <BentoGrid label="Today at a glance">
      <BigTile
        title="Today's pickups"
        value={n(bento && bento.today)}
        detail={bento && `${bento.waiting} need a collector · ${bento.moving} with a collector · ${bento.delivered} delivered`}
      />
      <Tile label="Late" value={n(bento && bento.late)} hint={bento && bento.late ? 'Window ended, not collected' : 'Nothing late'} warn={Boolean(bento && bento.late)} />
      <Tile label="Delivered today" value={n(bento && bento.delivered)} hint="Food that reached you" />
      <Tile label="Waiting for food" value={n(bento && bento.needFood)} hint="Requests with nothing reserved" />
      <Tile label="Food reserved" value={n(bento && bento.reserved)} hint="Held for you by a donor" />
      <Strip dot={Boolean(bento && bento.available.length)}>
        {!bento ? 'Loading collectors…'
          : bento.available.length
            ? <><span className="font-semibold">Available now:</span> {bento.available.join(', ')}</>
            : 'No collector is available right now.'}
      </Strip>
    </BentoGrid>
  )
}
