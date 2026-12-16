import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { BentoGrid, BigTile, Strip, Tile } from '../components/Bento.jsx'
import { NoteBox } from '../components/ContextCard.jsx'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelNote, PRIMARY_BUTTON,
} from '../components/Dashboard.jsx'
import DietChips from '../components/DietChips.jsx'
import PickupJourney from '../components/PickupJourney.jsx'
import PickupStatusBadge from '../components/PickupStatusBadge.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { donorBento, shortWindow } from '../lib/dashboards.js'
import { formatDhaka } from '../lib/events.js'
import { LISTING_STATUS_STYLES, PICKUP_SOON_MS, formatQuantity, timeLeftLabel, useFoodUnits } from '../lib/food.js'
import { useNow } from '../lib/useNow.js'

const REFRESH_MS = 20000

// The post statuses, for the list's filter.
const TILES = [
  { key: 'open', label: 'Open', hint: 'Nothing reserved yet', statuses: ['open'], tone: 'text-emerald-700' },
  { key: 'partly', label: 'Partly reserved', hint: 'Some food is still left', statuses: ['partially_reserved'], tone: 'text-amber-700' },
  { key: 'reserved', label: 'Fully reserved', hint: 'All of it is taken', statuses: ['reserved'], tone: 'text-blue-700' },
  { key: 'closed', label: 'Closed', hint: 'Cancelled or past pickup time', statuses: ['cancelled', 'expired'], tone: 'text-gray-900' },
]

const FILTERS = [
  { value: 'all', label: 'All posts' },
  ...TILES.map((tile) => ({ value: tile.key, label: tile.label })),
]

// What the collector is doing, from the donor's side.
const COLLECTOR_DOING = {
  assigned: 'is coming to pick it up',
  collected: 'has picked it up',
  in_transit: 'is taking it to',
}
const LIVE_STATUSES = ['assigned', 'collected', 'in_transit']
// Posts with something happening come first, then open ones, then the rest. Newest first inside each.
const POST_ORDER = (post) => {
  if ((post.reservations || []).some((r) => r.pickup && LIVE_STATUSES.includes(r.pickup.status))) return 0
  if (['open', 'partially_reserved'].includes(post.status)) return 1
  if (post.status === 'reserved') return 2
  return 3
}
const PAGE_SIZE = 5

// A donor's dashboard (/dashboard/donor), and /food/mine for hosts: their surplus food posts, and
// how much coordinators reserved (#24, #28). Refreshes on its own so new reservations show up.
export default function MyFoodListingsPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [listings, setListings] = useState(null)
  const [error, setError] = useState('')
  const [updatedAt, setUpdatedAt] = useState(null)
  const [filter, setFilter] = useState('all')
  const [deletingId, setDeletingId] = useState(null)
  const [rowErrors, setRowErrors] = useState({})
  const [notice, setNotice] = useState('')
  const [showAll, setShowAll] = useState(false)
  // Numbers each load; only the latest one may update the page. Bumped by a delete and on unmount,
  // so a load that started earlier can't bring back a deleted post or update an unmounted page.
  const loadSeq = useRef(0)
  const now = useNow(30000)

  // Deletes a post nobody has reserved (the server checks again, and refuses if anyone ever reserved it).
  async function deletePost(post) {
    if (!window.confirm(`Delete "${post.title}"? Coordinators will no longer see it. This can't be undone.`)) return
    setDeletingId(post._id)
    setRowErrors((current) => ({ ...current, [post._id]: undefined }))
    setNotice('')
    try {
      await api(`/api/food-listings/${post._id}`, { method: 'DELETE' })
      loadSeq.current += 1
      setListings((current) => current.filter((p) => p._id !== post._id))
      setNotice(`"${post.title}" was deleted.`)
    } catch (deleteError) {
      setRowErrors((current) => ({ ...current, [post._id]: deleteError.message }))
    } finally {
      setDeletingId(null)
    }
  }

  const loadListings = useCallback(() => {
    const mine = ++loadSeq.current
    return api('/api/food-listings/mine').then(
      ({ data }) => { if (mine === loadSeq.current) { setListings(data); setError(''); setUpdatedAt(new Date()) } },
      (loadError) => { if (mine === loadSeq.current) setError(loadError.message) },
    )
  }, [])

  // First load, then every REFRESH_MS while the page is visible (no need to poll a hidden tab).
  useEffect(() => {
    loadListings()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadListings()
    }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') loadListings() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      loadSeq.current += 1
    }
  }, [loadListings])

  const bento = listings ? donorBento(listings, now, PICKUP_SOON_MS) : null
  const reservedText = bento && Object.entries(bento.reservedByUnit).map(([unit, qty]) => formatQuantity(qty, unit, units)).join(' + ')
  const shown = (listings || [])
    .filter((post) => filter === 'all' || TILES.find((t) => t.key === filter).statuses.includes(post.status))
    .map((post, index) => ({ post, index }))
    .sort((a, b) => POST_ORDER(a.post) - POST_ORDER(b.post) || a.index - b.index)
    .map(({ post }) => post)
  const visible = showAll ? shown : shown.slice(0, PAGE_SIZE)
  const isDonor = user.role === 'donor'

  return (
    <DashboardPage
      eyebrow={isDonor ? 'Food Donor dashboard' : 'Surplus food · Food posts'}
      title={isDonor ? `Hello, ${user.name}` : 'My food posts'}
      subtitle="See how much of your food coordinators have reserved. All times are Dhaka time (BST)."
      actions={<Link to="/food/new" className={PRIMARY_BUTTON}>Post surplus food</Link>}
    >
      <Notice>{notice}</Notice>
      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your posts">{error}</NoteBox></div>}

      <BentoGrid label="Your food at a glance">
        <BigTile
          title="Food that found a home"
          value={bento ? reservedText || '0' : '–'}
          detail={bento && (reservedText
            ? `Reserved by coordinators from your ${bento.posts} ${bento.posts === 1 ? 'post' : 'posts'} · ${bento.delivered} delivered`
            : 'When a coordinator reserves your food, it shows here.')}
        />
        <Tile label="Open" value={bento ? bento.open : '–'} hint="Coordinators can still reserve" />
        <Tile
          label="Ending soon"
          value={bento ? bento.endingSoon : '–'}
          hint={bento && bento.endingSoon ? 'Pickup time ends within 2 hours' : 'Nothing about to end'}
          warn={Boolean(bento && bento.endingSoon)}
        />
        <Tile label="All taken" value={bento ? bento.full : '–'} hint="Fully reserved" />
        <Tile label="Closed" value={bento ? bento.closed : '–'} hint="Cancelled or time passed" />
        <Strip dot={Boolean(bento && bento.coming.length)}>
          {!bento ? 'Loading…'
            : bento.coming.length
              ? (
                <a href="#happening-now" className="flex flex-wrap items-center justify-between gap-2 hover:underline">
                  <span><span className="font-semibold">{bento.coming.length} {bento.coming.length === 1 ? 'pickup is' : 'pickups are'} happening now</span></span>
                  <span className="font-semibold text-emerald-700">Follow {bento.coming.length === 1 ? 'it' : 'them'} ↓</span>
                </a>
              )
              : 'No collector is on the way right now.'}
        </Strip>
      </BentoGrid>

      {/* Only the pickups in progress, each with its journey, so many posts never bury the live one. */}
      {bento && bento.coming.length > 0 && (
        <section id="happening-now" aria-labelledby="happening-title" className="mt-8 scroll-mt-6 rounded-xl border border-emerald-200 bg-white shadow-sm">
          <div className="flex items-center gap-2 border-b border-emerald-100 px-5 py-4">
            <span aria-hidden="true" className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-60 motion-safe:animate-ping" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-600" />
            </span>
            <h2 id="happening-title" className="text-lg font-semibold text-gray-900">Happening now</h2>
            <span className="text-sm text-gray-500">{bento.coming.length} {bento.coming.length === 1 ? 'pickup' : 'pickups'}</span>
          </div>
          <ul className="divide-y divide-gray-100">
            {bento.coming.map((c) => (
              <li key={c.key} className="px-5 py-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-base font-semibold text-gray-900">
                    {c.food} <span className="font-normal text-gray-500">· {formatQuantity(c.reservation.quantity, c.reservation.unit, units)}</span>
                  </p>
                  <span className="flex flex-wrap gap-1">
                    {c.pickup.revisedArrivalTime && <PickupStatusBadge status="delayed" />}
                    {c.pickup.late && <PickupStatusBadge status="late" />}
                  </span>
                </div>
                <p className="text-sm text-gray-700">
                  <span className="font-semibold">{c.collector}</span> {COLLECTOR_DOING[c.status]}
                  {c.status === 'in_transit' ? ` ${c.reservation.coordinator ? c.reservation.coordinator.name : 'the coordinator'}` : ''}
                  {c.status !== 'in_transit' && c.reservation.coordinator && <> for {c.reservation.coordinator.name}</>}
                  {c.pickup.revisedArrivalTime && <> · new ETA {formatDhaka(c.pickup.revisedArrivalTime, { hour: 'numeric', minute: '2-digit', hour12: true })}</>}
                </p>
                <div className="max-w-2xl"><PickupJourney pickup={c.pickup} compact showCollector /></div>
              </li>
            ))}
          </ul>
        </section>
      )}

      <ListPanel
        title="My food posts"
        shown={listings ? shown.length : null}
        controls={<FilterSelect value={filter} onChange={setFilter} options={FILTERS} />}
      >
        {!listings && !error && <PanelNote>Loading…</PanelNote>}
        {listings && listings.length === 0 && (
          <PanelEmpty title="No food posts yet">Post extra food and coordinators nearby can reserve it.</PanelEmpty>
        )}
        {listings && listings.length > 0 && shown.length === 0 && <PanelNote>No posts with this status.</PanelNote>}

        {shown.length > 0 && (
          <ul className="space-y-3 p-4">
            {visible.map((post) => (
              <PostCard
                key={post._id}
                post={post}
                units={units}
                now={now}
                deleting={deletingId === post._id}
                rowError={rowErrors[post._id]}
                onDelete={() => deletePost(post)}
              />
            ))}
          </ul>
        )}
        {shown.length > PAGE_SIZE && (
          <div className="border-t border-gray-100 px-5 py-3">
            <button type="button" onClick={() => setShowAll((all) => !all)} className="text-sm font-medium text-emerald-700 hover:underline">
              {showAll ? 'Show fewer' : `Show all ${shown.length} posts`}
            </button>
          </div>
        )}
      </ListPanel>

      <p className="mt-3 text-xs text-gray-500">
        {updatedAt && <>Updated {updatedAt.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka' })}, refreshes every {REFRESH_MS / 1000} seconds. </>}
        <button type="button" onClick={loadListings} className="font-medium text-emerald-700 hover:underline">Refresh now</button>
      </p>
    </DashboardPage>
  )
}

// One food post as a short story: what, how much is taken, when, and who is coming for it.
function PostCard({ post, units, now, deleting, rowError, onDelete }) {
  const percent = post.quantity > 0 ? Math.min(100, Math.round((post.reservedQuantity / post.quantity) * 100)) : 0
  const left = new Date(post.pickupEnd) - now
  const endingSoon = ['open', 'partially_reserved'].includes(post.status) && left > 0 && left <= PICKUP_SOON_MS
  return (
    <li className={`rounded-xl border bg-white p-4 ${endingSoon ? 'border-amber-300' : 'border-gray-200'}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-lg font-semibold text-gray-900">
            {post.title} <span className="font-normal text-gray-500">· {formatQuantity(post.quantity, post.unit, units)}</span>
          </h3>
          <p className="mt-0.5 flex flex-wrap items-center gap-2 text-sm">
            <span className="font-semibold text-gray-900">{shortWindow(post.pickupStart, post.pickupEnd, now)}</span>
            {endingSoon && (
              <span className="whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">⏰ Ends in {timeLeftLabel(left)}</span>
            )}
          </p>
          <p className="mt-0.5 truncate text-sm text-gray-600" title={post.pickupLocation.address}>{post.pickupLocation.address}</p>
        </div>
        <StatusBadge status={post.status} styles={LISTING_STATUS_STYLES} />
      </div>

      <div className="mt-3 max-w-xl">
        <span
          className="block h-2 overflow-hidden rounded-full bg-gray-100"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
          aria-label={`Share of ${post.title} reserved`}
        >
          <span className="block h-full bg-emerald-600" style={{ width: `${percent}%` }} />
        </span>
        <p className="mt-1 text-sm text-gray-700">
          <strong>{formatQuantity(post.reservedQuantity, post.unit, units)}</strong> of {formatQuantity(post.quantity, post.unit, units)} reserved
          {post.remainingQuantity > 0 && <span className="text-gray-500"> · {formatQuantity(post.remainingQuantity, post.unit, units)} left</span>}
        </p>
      </div>
      <div className="mt-2"><DietChips tags={post.dietaryTags} empty="No diet tags" /></div>

      {/* Who is holding the food and where its pickup is, so the donor knows who is coming. */}
      {(post.reservations || []).filter((r) => r.coordinator).map((r) => (
        <div key={r._id} className="mt-3 rounded-lg bg-gray-50 px-3 py-2">
          <p className="text-sm text-gray-700">
            <span className="font-semibold text-gray-900">{r.coordinator.name}</span>
            {' · '}{formatQuantity(r.quantity, r.unit, units)}
            {r.status === 'completed' && ' · picked up'}
            {' · '}<a href={`mailto:${r.coordinator.email}?subject=${encodeURIComponent(`Pickup: ${post.title}`)}`} className="text-emerald-700 hover:underline">Email</a>
            {/* #85 The donor sees delays and cancellations straight away. */}
            {r.pickup?.revisedArrivalTime && r.pickup.active && (
              <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                Delayed · new ETA {formatDhaka(r.pickup.revisedArrivalTime, { timeStyle: 'short' })}
              </span>
            )}
            {r.pickup?.late && (
              <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Late</span>
            )}
            {r.pickup?.status === 'cancelled' && (
              <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-gray-200 px-2 py-0.5 text-xs font-medium text-gray-700">
                Pickup cancelled{r.pickup.cancellationReason ? ` · ${r.pickup.cancellationReason}` : ''}
              </span>
            )}
          </p>
          {r.pickup && r.pickup.status !== 'cancelled' && r.pickup.status !== 'pending' && (
            <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-600">
              <PickupStatusBadge status={r.pickup.status} />
              {r.pickup.collector && <span>Collector: <span className="font-medium text-gray-800">{r.pickup.collector.name}</span></span>}
              {LIVE_STATUSES.includes(r.pickup.status) && <a href="#happening-now" className="font-medium text-emerald-700 hover:underline">Follow it ↑</a>}
            </p>
          )}
          {r.pickup && r.pickup.status === 'pending' && <p className="mt-1 text-xs text-gray-600">The coordinator is choosing a collector.</p>}
          {!r.pickup && <p className="mt-1 text-xs text-gray-600">Reserved. The coordinator will arrange a pickup.</p>}
        </div>
      ))}

      <div className="mt-3 flex flex-wrap items-center gap-4 text-sm">
        {post.status === 'open' && (
          <Link to={`/food/${post._id}/edit`} className="font-medium text-emerald-700 hover:underline">Edit</Link>
        )}
        {post.canDelete ? (
          <button type="button" onClick={onDelete} disabled={deleting} className="text-red-700 hover:underline disabled:opacity-50">
            {deleting ? 'Deleting…' : 'Delete'}
          </button>
        ) : (
          <span className="text-xs text-gray-500" title="A coordinator has reserved food from this post, so it can't be deleted. You can cancel it instead.">
            {post.reservedQuantity > 0 ? 'Reserved, so it can’t be deleted' : 'Was reserved, so it can’t be deleted'}
          </span>
        )}
        {rowError && <span role="alert" className="text-xs text-red-700">{rowError}</span>}
      </div>
    </li>
  )
}
