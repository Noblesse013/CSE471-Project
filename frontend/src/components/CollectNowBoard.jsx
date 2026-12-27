import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api.js'
import { collectBoard } from '../lib/collectNow.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { foodIconFor } from '../lib/foodArt.js'
import { useNow } from '../lib/useNow.js'
import DietChips from './DietChips.jsx'
import { FoodIcon } from './FoodArt.jsx'
import { FreshnessTimer } from './FoodVisuals.jsx'
import ReserveBox from './ReserveBox.jsx'

const SHOWN = 6
const TIME = { timeStyle: 'short' }
const BADGES = {
  now: { text: 'Collect now', className: 'bg-brand-700 text-white' },
  today: { text: 'Open now', className: 'bg-leaf-light text-ink' },
  later: { text: 'Opens later', className: 'bg-butter text-ink' },
}

// On the coordinator's dashboard: all the food that fits their open requests in one place, the
// post about to close first, each with the Reserve box, so food is claimed before it spoils.
// Posts with under an hour left pulse. `requests` are the coordinator's requests; onReserved runs
// after a reservation so the page reloads its numbers.
export default function CollectNowBoard({ requests, onReserved }) {
  const { units } = useFoodUnits()
  const now = useNow(30000)
  const [lists, setLists] = useState(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [showAll, setShowAll] = useState(false)

  // The requests still waiting for food. The dashboard reloads them every 30 seconds, and the
  // board fetches their suggestions again each time, so new posts appear.
  const open = useMemo(
    () => (requests || []).filter((r) => ['pending', 'matched'].includes(r.status) && r.stillNeeded > 0),
    [requests],
  )

  useEffect(() => {
    if (open.length === 0) return undefined
    let active = true
    Promise.all(open.map((request) => api(`/api/food-requests/${request._id}/matches`).then(
      ({ data }) => ({ request, matches: data }),
      () => ({ request, matches: [] }), // one request failing leaves the others on the board
    ))).then(
      (result) => { if (active) { setLists(result); setError('') } },
      (loadError) => active && setError(loadError.message),
    )
    return () => { active = false }
  }, [open, reload])

  if (!requests || open.length === 0) return null
  const board = lists ? collectBoard(lists, now) : []
  const shown = showAll ? board : board.slice(0, SHOWN)
  const urgent = board.filter((entry) => entry.urgency === 'now').length

  return (
    <section aria-labelledby="collect-heading" className="card mt-8 overflow-hidden">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b-2 border-ink bg-butter px-5 py-4 sm:px-6">
        <div>
          <h2 id="collect-heading" className="section-title">Food to collect</h2>
          <p className="mt-0.5 text-sm text-gray-800">Food that fits your requests, the one closing soonest first.</p>
        </div>
        {lists && (
          <p className="text-sm font-semibold text-ink" aria-live="polite">
            {board.length} {board.length === 1 ? 'post' : 'posts'}
            {urgent > 0 && <> · <span className="text-brand-700">{urgent} closing within the hour</span></>}
          </p>
        )}
      </div>

      {!lists && !error && <p className="px-5 py-6 text-sm text-gray-600 sm:px-6">Finding food for your requests…</p>}
      {error && <p className="px-5 py-6 text-sm text-red-800 sm:px-6">Couldn't load the food: {error}</p>}
      {lists && board.length === 0 && (
        <p className="px-5 py-6 text-sm text-gray-700 sm:px-6">
          No open food fits your requests right now. This board checks again every time your dashboard refreshes.
        </p>
      )}

      {shown.length > 0 && (
        <ul className="grid gap-4 p-5 sm:p-6 lg:grid-cols-2">
          {shown.map(({ match, request, alsoFits, urgency }) => {
            const post = match.listing
            const badge = BADGES[urgency]
            return (
              <li key={post._id} className={`relative flex flex-col gap-3 rounded-[12px] border-2 border-ink bg-paper p-4 shadow-[3px_3px_0_var(--color-ink)] ${urgency === 'now' ? 'collect-urgent' : ''}`}>
                <div className="flex items-start gap-3">
                  <FoodIcon name={foodIconFor(post.title)} className="w-11 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <span className={`inline-block rounded-full border-2 border-ink px-2 py-0.5 text-[11px] font-bold ${badge.className}`}>{badge.text}</span>
                    <h3 className="mt-1 font-bold text-ink">{post.title}</h3>
                    <p className="text-sm text-gray-700">
                      <strong className="text-ink">{formatQuantity(post.remainingQuantity, post.unit, units)}</strong> left ·{' '}
                      {formatDhaka(post.pickupStart, TIME)} – {formatDhaka(post.pickupEnd, TIME)}
                    </p>
                    <p className="truncate text-xs text-gray-600" title={post.pickupLocation.address}>From {post.pickupLocation.address}</p>
                  </div>
                </div>
                <FreshnessTimer post={post} now={now} />
                {post.dietaryTags && post.dietaryTags.length > 0 && <DietChips tags={post.dietaryTags} />}
                <p className="text-xs text-gray-600">
                  For your request of {formatQuantity(request.quantity, request.unit, units)}
                  {alsoFits > 0 && `, and fits ${alsoFits} more`} ·{' '}
                  <Link to={`/food/requests/${request._id}#suggested-food`} className="link">details</Link>
                </p>
                <div className="mt-auto">
                  <ReserveBox
                    key={`${post._id}-${post.remainingQuantity}-${request.stillNeeded}`}
                    match={match}
                    request={request}
                    onReserved={(data) => { setReload((n) => n + 1); if (onReserved) onReserved(data) }}
                    onStale={() => setReload((n) => n + 1)}
                  />
                </div>
              </li>
            )
          })}
        </ul>
      )}
      {board.length > SHOWN && (
        <div className="border-t-2 border-dashed border-ink/15 px-5 py-3 sm:px-6">
          <button type="button" onClick={() => setShowAll((all) => !all)} className="link text-sm">
            {showAll ? 'Show fewer' : `Show all ${board.length}`}
          </button>
        </div>
      )}
    </section>
  )
}
