import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { DashboardPage, ListPanel, PanelEmpty, PanelError, PanelNote } from '../components/Dashboard.jsx'
import PickupJourney from '../components/PickupJourney.jsx'
import PickupStatusBadge from '../components/PickupStatusBadge.jsx'
import { api } from '../lib/api.js'
import { PICKUP_STAGES, lastActivity, pickupStage, shortWindow } from '../lib/dashboards.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { useNow } from '../lib/useNow.js'
import { describeActivity, formatTime, isDelayed, pickupRef } from '../lib/pickups.js'

// /pickups: the coordinator's Pickup Dashboard (#83-#85). The stage tiles along the top are also
// the filter; the list is grouped by what needs doing (no collector yet first), and each card tells
// the pickup's story: the food, from where to where, when, where it is now and its last update.
// There is no GPS: a step moves when the collector taps it, and the last update says when.

const REFRESH_MS = 20000

const WHEN_CHIPS = [
  { value: 'today', label: 'Today' },
  { value: 'upcoming', label: 'Today and later' },
  { value: 'all', label: 'All dates' },
]
// Extra filters that cut across the stages.
const FLAG_CHIPS = [
  { value: 'late', label: 'Late', match: (p) => p.late },
  { value: 'delayed', label: 'Delayed', match: (p) => isDelayed(p) },
  { value: 'cancelled', label: 'Cancelled', match: (p) => p.status === 'cancelled' },
]
// The list's groups, in order. Cancelled pickups only show when asked for.
const GROUPS = [
  ...PICKUP_STAGES.map((stage) => ({ key: stage.key, label: stage.key === 'done' ? 'Delivered' : stage.label })),
  { key: 'cancelled', label: 'Cancelled' },
]

const dhakaDay = (date) => formatDhaka(date, { year: 'numeric', month: '2-digit', day: '2-digit' })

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

function chipClass(active) {
  return `rounded-full px-3.5 py-1.5 text-sm font-semibold transition-colors ${
    active ? 'bg-gray-900 text-white' : 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
  }`
}

export default function PickupDashboardPage() {
  const { units } = useFoodUnits()
  const [pickups, setPickups] = useState(null)
  const [error, setError] = useState(null)
  const [search, setSearch] = useState('')
  const [stage, setStage] = useState('')
  const [flag, setFlag] = useState('')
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
  const flagMatch = FLAG_CHIPS.find((chip) => chip.value === flag)
  const shown = inRange.filter((pickup) => (!stage || pickupStage(pickup) === stage)
    && (!flagMatch || flagMatch.match(pickup))
    && (flag === 'cancelled' || pickup.status !== 'cancelled')
    && matchesSearch(pickup, search.trim()))
  const groups = GROUPS
    .map((group) => ({ ...group, items: shown.filter((pickup) => pickupStage(pickup) === group.key) }))
    .filter((group) => group.items.length)
  const totalQuantity = shown.reduce((sum, pickup) => {
    sum[pickup.unit] = (sum[pickup.unit] || 0) + pickup.quantity
    return sum
  }, {})
  const quantitySummary = Object.entries(totalQuantity).map(([unit, quantity]) => formatQuantity(quantity, unit, units)).join(' + ')
  const filtered = Boolean(stage || flag || search.trim())

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-gray-50">
    <DashboardPage
      eyebrow="Pickup coordination"
      title="Pickup Dashboard"
      subtitle="Every pickup from assignment to arrival. All times are Dhaka time (BST)."
    >
      <p className="mt-2 inline-flex items-center gap-2 text-sm font-medium text-emerald-700">
        <span aria-hidden="true" className="relative flex h-2 w-2">
          <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
          <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-600" />
        </span>
        Today · {formatDhaka(now, { dateStyle: 'medium' })} · updates every {REFRESH_MS / 1000} seconds
      </p>

      {/* The stage tiles: the count, and a tap shows only that stage. */}
      <div role="group" aria-label="Show pickups by stage" className="mt-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {PICKUP_STAGES.map((item) => {
          const count = pickups ? inRange.filter((pickup) => pickupStage(pickup) === item.key).length : null
          const active = stage === item.key
          const urgent = item.key === 'needs' && count > 0
          return (
            <button
              key={item.key}
              type="button"
              aria-pressed={active}
              onClick={() => setStage(active ? '' : item.key)}
              className={`rounded-2xl p-4 text-left transition ${
                active ? 'bg-emerald-700 text-white shadow-md'
                  : urgent ? 'bg-amber-100 text-amber-950 hover:bg-amber-200'
                    : 'border border-gray-200 bg-white text-gray-900 hover:border-emerald-300'
              }`}
            >
              <span className={`block text-sm font-semibold ${active ? 'text-emerald-50' : urgent ? 'text-amber-900' : 'text-gray-700'}`}>{item.label}</span>
              <span className="mt-1 block text-3xl font-bold">{count ?? '–'}</span>
              <span className={`block text-xs ${active ? 'text-emerald-50' : urgent ? 'text-amber-900' : 'text-gray-500'}`}>
                {active ? 'Showing only these · tap to show all' : item.hint}
              </span>
            </button>
          )
        })}
      </div>

      <ListPanel title={when === 'today' ? "Today's pickups" : 'Pickups'} shown={pickups ? shown.length : null}>
        <div className="space-y-3 border-b border-gray-200 px-5 py-4">
          <label className="relative block sm:max-w-sm">
            <span className="sr-only">Search pickups</span>
            <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-gray-400">
              <circle cx="9" cy="9" r="5.5" /><path d="m13.5 13.5 3 3" strokeLinecap="round" />
            </svg>
            <input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search food, place or collector…"
              className="w-full rounded-full border border-gray-300 py-2 pl-9 pr-3 text-sm"
            />
          </label>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Filter pickups">
            {WHEN_CHIPS.map((chip) => (
              <button key={chip.value} type="button" aria-pressed={when === chip.value} onClick={() => setWhen(chip.value)} className={chipClass(when === chip.value)}>
                {chip.label}
              </button>
            ))}
            <span aria-hidden="true" className="mx-1 hidden w-px self-stretch bg-gray-200 sm:block" />
            {FLAG_CHIPS.map((chip) => (
              <button key={chip.value} type="button" aria-pressed={flag === chip.value} onClick={() => setFlag(flag === chip.value ? '' : chip.value)} className={chipClass(flag === chip.value)}>
                {chip.label}
              </button>
            ))}
          </div>
        </div>

        {error && <PanelError what="your pickups" error={error} onRetry={load} />}
        {!pickups && !error && <PanelNote>Loading…</PanelNote>}
        {pickups && pickups.length === 0 && (
          <PanelEmpty title="No pickups yet">
            Reserve food for one of your requests, then arrange its pickup from the request page.
          </PanelEmpty>
        )}
        {pickups && pickups.length > 0 && shown.length === 0 && (
          <PanelNote>
            No pickups match.{' '}
            {filtered && (
              <button type="button" onClick={() => { setStage(''); setFlag(''); setSearch('') }} className="font-medium text-emerald-700 underline">
                Clear filters
              </button>
            )}
          </PanelNote>
        )}

        {groups.map((group) => (
          <section key={group.key} aria-labelledby={`group-${group.key}`} className="px-4 pt-4 last:pb-4">
            <h3 id={`group-${group.key}`} className="px-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
              {group.label} <span className="font-normal">· {group.items.length}</span>
            </h3>
            <ul className="mt-2 space-y-3">
              {group.items.map((pickup) => <PickupStory key={pickup._id} pickup={pickup} units={units} now={now} />)}
            </ul>
          </section>
        ))}
        {shown.length > 0 && (
          <p className="mt-4 border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
            Showing {shown.length} of {inRange.length} {inRange.length === 1 ? 'pickup' : 'pickups'}
            {quantitySummary && ` · ${quantitySummary}`}
          </p>
        )}
      </ListPanel>
    </DashboardPage>
    </div>
  )
}

// One pickup as a short story: what, from where to where, when, and where it is now.
function PickupStory({ pickup, units, now }) {
  const pending = pickup.status === 'pending'
  const when = shortWindow(pickup.pickupWindowStart || pickup.scheduledPickupTime, pickup.pickupWindowEnd, now)
  const last = lastActivity(pickup)
  const described = last && describeActivity(last)
  const latest = described && { at: last.at, text: [described.title, described.detail].filter(Boolean).join(' — ') }
  return (
    <li className={`rounded-xl border bg-white p-4 ${pickup.late ? 'border-red-200' : 'border-gray-200'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-gray-500">{pickupRef(pickup)}</p>
          <h3 className="text-lg font-semibold text-gray-900">
            {pickup.foodName} <span className="font-normal text-gray-500">· {formatQuantity(pickup.quantity, pickup.unit, units)}</span>
          </h3>
          <p className="mt-0.5 text-sm text-gray-600">
            <span className="break-words">{pickup.pickupLocation}</span>
            <span aria-label="to" className="mx-1.5 text-gray-400">→</span>
            <span className="break-words">{pickup.destination}</span>
          </p>
          {when && <p className="mt-1 text-sm font-semibold text-gray-900">{when}</p>}
        </div>
        <span className="flex flex-wrap gap-1">
          <PickupStatusBadge status={pickup.status} />
          {isDelayed(pickup) && <PickupStatusBadge status="delayed" />}
          {pickup.late && <PickupStatusBadge status="late" />}
        </span>
      </div>

      {pending ? (
        <p className="mt-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">No collector yet. Choose one so the food can be picked up.</p>
      ) : (
        <div className="max-w-2xl"><PickupJourney pickup={pickup} compact showCollector /></div>
      )}

      {latest && (
        <p className="mt-2 text-xs text-gray-600">
          <span className="font-medium text-gray-800">Last update {formatTime(latest.at)}</span>
          {' · '}{latest.text}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        {pickup.collector && <span className="text-gray-600">Collector: <span className="font-medium text-gray-900">{pickup.collector.name}</span></span>}
        {pending && (
          <Link to={`/pickups/${pickup._id}#assign`} className="rounded-md bg-emerald-700 px-4 py-2 font-medium text-white hover:bg-emerald-800">Assign collector</Link>
        )}
        <Link to={`/pickups/${pickup._id}`} className="font-medium text-emerald-700 hover:underline">View details →</Link>
      </div>
    </li>
  )
}
