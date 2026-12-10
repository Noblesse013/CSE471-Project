import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DashboardPage, FilterSelect, ListPanel, PanelEmpty, PanelError, PanelNote, Row, RowActions, RowList, StatTiles,
} from '../components/Dashboard.jsx'
import PickupStatusBadge from '../components/PickupStatusBadge.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { useNow } from '../lib/useNow.js'
import { PICKUP_STATUS_STYLES, formatWindow, isDelayed, pickupRef } from '../lib/pickups.js'

// /pickups: the coordinator's Pickup Dashboard (#83-#85), laid out like the mockup (Figma):
// count tiles, a search and filter bar, then one row per pickup with its next action.

const REFRESH_MS = 20000
const COLUMNS = 'md:grid-cols-[minmax(0,1.3fr)_7rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem_9rem_8rem]'

const TILES = [
  { key: 'pending', label: 'Awaiting assignment', hint: 'Ready for a collector', tone: 'text-amber-700', match: (p) => p.status === 'pending' },
  { key: 'assigned', label: 'Assigned', hint: 'Collector confirmed', tone: 'text-gray-900', match: (p) => p.status === 'assigned' },
  { key: 'in_transit', label: 'In transit', hint: 'Collected, on the way', tone: 'text-gray-900', match: (p) => ['collected', 'in_transit'].includes(p.status) },
  { key: 'delivered', label: 'Completed', hint: 'Physical delivery completed', tone: 'text-emerald-700', match: (p) => p.status === 'delivered' },
]

const STATUS_FILTERS = [
  { value: 'all', label: 'All' },
  ...['pending', 'assigned', 'collected', 'in_transit', 'delivered', 'cancelled'].map((status) => ({ value: status, label: PICKUP_STATUS_STYLES[status].label })),
  { value: 'delayed', label: 'Delayed' },
  { value: 'late', label: 'Late' },
]
const WHEN_FILTERS = [
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Today and later' },
  { value: 'all', label: 'All dates' },
]

const dhakaDay = (date) => formatDhaka(date, { year: 'numeric', month: '2-digit', day: '2-digit' })

function matchesStatus(pickup, filter) {
  if (filter === 'all') return true
  if (filter === 'delayed') return isDelayed(pickup)
  if (filter === 'late') return pickup.late
  return pickup.status === filter
}

function matchesWhen(pickup, when, today) {
  if (when === 'all') return true
  const day = dhakaDay(pickup.pickupWindowStart || pickup.scheduledPickupTime)
  return when === 'today' ? day === today : day >= today
}

function matchesSearch(pickup, text) {
  if (!text) return true
  const haystack = [pickupRef(pickup), pickup.foodName, pickup.pickupLocation, pickup.destination, pickup.collector?.name]
    .filter(Boolean).join(' ').toLowerCase()
  return haystack.includes(text.toLowerCase())
}

export default function PickupDashboardPage() {
  const { units } = useFoodUnits()
  const [pickups, setPickups] = useState(null)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [when, setWhen] = useState('today')
  const now = useNow(60000)

  const load = useCallback(() => api('/api/pickups').then(
    ({ data }) => { setPickups(data); setError(null) },
    (loadError) => setError(loadError),
  ), [])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load])

  const today = dhakaDay(now)
  const inRange = (pickups || []).filter((pickup) => matchesWhen(pickup, when, today))
  const shown = inRange.filter((pickup) => matchesStatus(pickup, status) && matchesSearch(pickup, search.trim()))
  const totalQuantity = shown.reduce((sum, pickup) => {
    sum[pickup.unit] = (sum[pickup.unit] || 0) + pickup.quantity
    return sum
  }, {})
  const quantitySummary = Object.entries(totalQuantity).map(([unit, quantity]) => formatQuantity(quantity, unit, units)).join(' + ')

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-gray-50">
    <DashboardPage
      eyebrow="Pickup coordination"
      title="Pickup Dashboard"
      subtitle="Coordinate surplus food pickups, from assignment to arrival. All times are Dhaka time (BST)."
    >
      <p className="mt-2 inline-flex items-center gap-1.5 text-sm font-medium text-emerald-700">
        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
        Today · {formatDhaka(now, { dateStyle: 'medium' })} · BST
      </p>

      <StatTiles tiles={TILES.map((tile) => ({ ...tile, value: pickups ? inRange.filter(tile.match).length : null }))} />

      <ListPanel
        title={when === 'today' ? "Today's pickups" : 'Pickups'}
        shown={pickups ? shown.length : null}
        controls={(
          <>
            <label className="relative block">
              <span className="sr-only">Search pickups</span>
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-gray-400">
                <circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3 3" strokeLinecap="round" />
              </svg>
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search food, place or collector…"
                className="w-64 rounded-md border border-gray-300 py-1.5 pl-8 pr-2 text-sm"
              />
            </label>
            <FilterSelect label="Status" value={status} onChange={setStatus} options={STATUS_FILTERS} />
            <FilterSelect label="When" value={when} onChange={setWhen} options={WHEN_FILTERS} />
          </>
        )}
      >
        {error && <PanelError what="your pickups" error={error} onRetry={load} />}
        {!pickups && !error && <PanelNote>Loading…</PanelNote>}
        {pickups && pickups.length === 0 && (
          <PanelEmpty title="No pickups yet">
            Reserve food for one of your requests, then arrange its pickup from the request page.
          </PanelEmpty>
        )}
        {pickups && pickups.length > 0 && shown.length === 0 && <PanelNote>No pickups match these filters.</PanelNote>}

        {shown.length > 0 && (
          <RowList
            columns={COLUMNS}
            headings={['Pickup', 'Quantity', 'Pickup location', 'Destination', 'Pickup window', 'Collector', 'Status', 'Actions']}
          >
            {shown.map((pickup) => (
              <Row key={pickup._id} columns={COLUMNS}>
                <span className="min-w-0">
                  <span className="block text-xs font-medium text-gray-500">{pickupRef(pickup)}</span>
                  <span className="block font-semibold text-gray-900">{pickup.foodName}</span>
                </span>
                <span className="text-gray-800">{formatQuantity(pickup.quantity, pickup.unit, units)}</span>
                <span className="break-words text-gray-700">{pickup.pickupLocation}</span>
                <span className="break-words text-gray-700">{pickup.destination}</span>
                <span className="text-gray-700">{formatWindow(pickup) || formatDhaka(pickup.scheduledPickupTime, { dateStyle: 'medium', timeStyle: 'short' })}</span>
                <span className={pickup.collector ? 'text-gray-800' : 'text-gray-500'}>{pickup.collector ? pickup.collector.name : 'Not assigned'}</span>
                <span className="flex flex-wrap gap-1">
                  <PickupStatusBadge status={pickup.status} />
                  {isDelayed(pickup) && <PickupStatusBadge status="delayed" />}
                  {pickup.late && <PickupStatusBadge status="late" />}
                </span>
                <RowActions>
                  <Link to={`/pickups/${pickup._id}`} className="font-medium text-emerald-700 hover:underline">View details →</Link>
                  {pickup.status === 'pending' && (
                    <Link to={`/pickups/${pickup._id}#assign`} className="font-medium text-emerald-700 hover:underline">Assign collector →</Link>
                  )}
                </RowActions>
              </Row>
            ))}
          </RowList>
        )}
        {shown.length > 0 && (
          <p className="border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
            Showing {shown.length} of {inRange.length} {inRange.length === 1 ? 'pickup' : 'pickups'}
            {quantitySummary && ` · ${quantitySummary}`}
          </p>
        )}
      </ListPanel>
    </DashboardPage>
    </div>
  )
}
