import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { NoteBox } from '../components/ContextCard.jsx'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelNote, PRIMARY_BUTTON, Row, RowActions, RowList, StatTiles,
} from '../components/Dashboard.jsx'
import DietChips from '../components/DietChips.jsx'
import PickupTimeline from '../components/PickupTimeline.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { LISTING_STATUS_STYLES, PICKUP_SOON_MS, formatQuantity, timeLeftLabel, useFoodUnits } from '../lib/food.js'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }
const REFRESH_MS = 20000

// The count tiles along the top, like the coordinator's dashboard.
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

const COLUMNS = 'md:grid-cols-[minmax(0,1.2fr)_11rem_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_8rem_6rem]'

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
  // Numbers each load; only the latest one may update the page. Bumped by a delete and on unmount,
  // so a load that started earlier can't bring back a deleted post or update an unmounted page.
  const loadSeq = useRef(0)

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

  const count = (statuses) => (listings || []).filter((post) => statuses.includes(post.status)).length
  const shown = (listings || []).filter((post) => filter === 'all' || TILES.find((t) => t.key === filter).statuses.includes(post.status))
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

      <StatTiles tiles={TILES.map((tile) => ({ ...tile, value: listings ? count(tile.statuses) : null }))} />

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
          <RowList columns={COLUMNS} headings={['Food', 'Reserved', 'Pickup time', 'Pickup at', 'Diet', 'Status', 'Actions']}>
            {shown.map((post) => {
              const percent = post.quantity > 0 ? Math.min(100, Math.round((post.reservedQuantity / post.quantity) * 100)) : 0
              return (
                <Row key={post._id} columns={COLUMNS}>
                  <span>
                    <span className="block font-semibold text-gray-900">{post.title}</span>
                    <span className="text-gray-600">{formatQuantity(post.quantity, post.unit, units)} posted</span>
                  </span>
                  <div>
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
                    <span className="mt-1 block text-gray-700">
                      <strong>{formatQuantity(post.reservedQuantity, post.unit, units)}</strong> reserved
                      {post.remainingQuantity > 0 && <span className="text-gray-500"> · {formatQuantity(post.remainingQuantity, post.unit, units)} left</span>}
                    </span>
                    {/* Who is holding the food, so the donor knows who is coming and can get in touch. */}
                    {(post.reservations || []).map((r) => r.coordinator && (
                      <div key={r._id} className="mt-1 text-xs text-gray-600">
                        <span className="font-medium text-gray-800">{r.coordinator.name}</span>
                        {' · '}{formatQuantity(r.quantity, r.unit, units)}
                        {r.status === 'completed' && ' · picked up'}
                        {r.pickup && r.pickup.collector && r.pickup.status === 'assigned' && (
                          <> · Collector <span className="font-medium text-gray-800">{r.pickup.collector.name}</span> is coming</>
                        )}
                        {' · '}<a href={`mailto:${r.coordinator.email}?subject=${encodeURIComponent(`Pickup: ${post.title}`)}`} className="text-emerald-700 hover:underline">{r.coordinator.email}</a>
                        {/* #85 The donor sees delays and cancellations without opening the timeline. */}
                        {r.pickup?.revisedArrivalTime && r.pickup.active && (
                          <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            Delayed · revised ETA {formatDhaka(r.pickup.revisedArrivalTime, TIME)}
                          </span>
                        )}
                        {r.pickup?.late && (
                          <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">
                            Late
                          </span>
                        )}
                        {r.pickup?.status === 'cancelled' && (
                          <span className="ml-2 inline-block whitespace-nowrap rounded-full bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
                            Pickup cancelled{r.pickup.cancellationReason ? ` · ${r.pickup.cancellationReason}` : ''}
                          </span>
                        )}
                        <PickupTimeline activity={r.pickup?.activity} />
                      </div>
                    ))}
                  </div>
                  <span>
                    <span className="block text-gray-700">{formatDhaka(post.pickupStart, TIME)} – {formatDhaka(post.pickupEnd, TIME)}</span>
                    {/* Food still waiting for a coordinator, and the pickup window is closing. */}
                    {['open', 'partially_reserved'].includes(post.status) && updatedAt && (() => {
                      const left = new Date(post.pickupEnd) - updatedAt.getTime()
                      if (left <= 0 || left > PICKUP_SOON_MS) return null
                      return (
                        <span className="mt-1 inline-block whitespace-nowrap rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                          ⏰ Ends in {timeLeftLabel(left)}
                        </span>
                      )
                    })()}
                  </span>
                  <span className="truncate text-gray-700" title={post.pickupLocation.address}>{post.pickupLocation.address}</span>
                  <DietChips tags={post.dietaryTags} empty="No diet tags" />
                  <span><StatusBadge status={post.status} styles={LISTING_STATUS_STYLES} /></span>
                  <RowActions>
                    {post.status === 'open' && (
                      <Link to={`/food/${post._id}/edit`} className="font-medium text-emerald-700 hover:underline">Edit</Link>
                    )}
                    {post.canDelete ? (
                      <button
                        type="button"
                        onClick={() => deletePost(post)}
                        disabled={deletingId === post._id}
                        className="text-left text-red-700 hover:underline disabled:opacity-50"
                      >
                        {deletingId === post._id ? 'Deleting…' : 'Delete'}
                      </button>
                    ) : (
                      <span
                        className="text-xs text-gray-500"
                        title="A coordinator has reserved food from this post, so it can't be deleted. You can cancel it instead."
                      >
                        {post.reservedQuantity > 0 ? 'Reserved' : 'Was reserved'}
                      </span>
                    )}
                    {rowErrors[post._id] && <span role="alert" className="text-xs text-red-700">{rowErrors[post._id]}</span>}
                  </RowActions>
                </Row>
              )
            })}
          </RowList>
        )}
      </ListPanel>

      <p className="mt-3 text-xs text-gray-500">
        {updatedAt && <>Updated {updatedAt.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka' })}, refreshes every {REFRESH_MS / 1000} seconds. </>}
        <button type="button" onClick={loadListings} className="font-medium text-emerald-700 hover:underline">Refresh now</button>
      </p>
    </DashboardPage>
  )
}
