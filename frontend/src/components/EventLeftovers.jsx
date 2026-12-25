import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api.js'
import { placeOf } from '../lib/events.js'
import { formatQuantity, unitTakesDecimals, useFoodUnits } from '../lib/food.js'
import { COURSE_COLOURS, foodIconFor } from '../lib/foodArt.js'
import { eaterLimit, leftoverEstimate, likelyEaters, sharePath } from '../lib/leftovers.js'
import { FoodIcon } from './FoodArt.jsx'

// On a completed event's page: a helper that guesses what food is left from the menu and how many
// people ate, with one button per dish that opens a food post already filled in. Below it, the
// leftover food already shared from this event (#24), how much is reserved and by whom (#28).
export default function EventLeftovers({ event }) {
  const { units } = useFoodUnits()
  const [posts, setPosts] = useState(null)

  useEffect(() => {
    let active = true
    api('/api/food-listings/mine').then(
      ({ data }) => active && setPosts(data.filter((post) => String(post.eventId) === String(event._id))),
      () => active && setPosts([]), // just leave the list out; the posts page shows any error
    )
    return () => { active = false }
  }, [event._id])

  const shared = new Set((posts || []).map((post) => post.title.trim().toLowerCase()))

  return (
    <>
      <LeftoverHelper event={event} units={units} shared={shared} />
      {posts && posts.length > 0 && <SharedPosts posts={posts} units={units} />}
    </>
  )
}

function LeftoverHelper({ event, units, shared }) {
  const limit = eaterLimit(event)
  const [ate, setAte] = useState(() => Math.min(limit, likelyEaters(event)))
  const takesDecimals = (unit) => (units ? unitTakesDecimals(unit, units) : true)
  const dishes = leftoverEstimate(event, ate, takesDecimals)
  const withFood = dishes.filter((dish) => dish.left > 0)
  const rsvp = event.rsvpSummary || {}
  const where = placeOf(event)

  return (
    <section aria-labelledby="leftover-helper-heading" className="card mt-8 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink bg-leaf-light px-5 py-4 sm:px-6">
        <div>
          <h2 id="leftover-helper-heading" className="section-title">Got food left over?</h2>
          <p className="mt-0.5 text-sm text-gray-800">Share it while it is fresh. An orphanage or outreach group nearby can collect it today.</p>
        </div>
        <Link to={`/food/new?eventId=${event._id}`} className="btn btn-secondary btn-sm">Post by hand</Link>
      </div>

      {dishes.length === 0 ? (
        <p className="px-5 py-5 text-sm text-gray-700 sm:px-6">
          This event has no menu, so there is nothing to estimate. Use <strong>Post by hand</strong> to share what is left.
        </p>
      ) : (
        <div className="px-5 py-5 sm:px-6">
          <label htmlFor="leftover-ate" className="flex flex-wrap items-baseline justify-between gap-2 text-sm font-semibold text-ink">
            <span>About how many people ate?</span>
            <span className="font-display text-2xl">{ate}</span>
          </label>
          <input
            id="leftover-ate"
            type="range"
            min="0"
            max={limit}
            step="1"
            value={ate}
            onChange={(e) => setAte(Number(e.target.value))}
            aria-describedby="leftover-ate-hint"
            className="mt-2 w-full accent-brand-700"
          />
          <p id="leftover-ate-hint" className="mt-1 text-xs text-gray-600">
            You expected {event.guestCount}; {(rsvp.attending || 0) + (rsvp.maybe || 0)} said yes or maybe. Drag to match the day,
            and the amounts below follow. They are a guess from your menu, so check before posting.
          </p>

          <ul className="mt-5 divide-y-2 divide-dashed divide-ink/15">
            {dishes.map((dish) => {
              const done = shared.has(dish.name.trim().toLowerCase())
              return (
                <li key={dish.id} className={`flex flex-wrap items-center gap-3 py-3 sm:flex-nowrap ${dish.left > 0 ? '' : 'opacity-55'}`}>
                  <FoodIcon name={foodIconFor(dish.name)} className="w-10 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                      <span className="font-bold text-ink">{dish.name}</span>
                      <span className="text-gray-700">
                        {dish.left > 0
                          ? <>about <strong className="text-ink">{formatQuantity(dish.left, dish.unit, units)}</strong> left of {formatQuantity(roundMade(dish.made), dish.unit, units)}</>
                          : 'probably all eaten'}
                      </span>
                    </p>
                    <div aria-hidden="true" className="mt-1.5 h-3 overflow-hidden rounded-full border-2 border-ink bg-paper">
                      <div
                        className="h-full rounded-full transition-[width] duration-300 motion-reduce:transition-none"
                        style={{ width: `${Math.round(dish.share * 100)}%`, background: COURSE_COLOURS[dish.category] || COURSE_COLOURS.main }}
                      />
                    </div>
                  </div>
                  {done ? (
                    <span className="chip shrink-0 bg-leaf-light">✓ Shared</span>
                  ) : dish.left > 0 ? (
                    <Link to={sharePath(event._id, dish, where)} className="btn btn-primary btn-sm shrink-0" aria-label={`Share ${dish.name}`}>
                      Share this →
                    </Link>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <p className="mt-3 text-sm font-semibold text-ink" aria-live="polite">
            {withFood.length > 0
              ? `${withFood.length} of ${dishes.length} ${dishes.length === 1 ? 'dish' : 'dishes'} probably have food to share.`
              : 'Everything was probably eaten. Wonderful! If not, post what is left by hand.'}
          </p>
        </div>
      )}
    </section>
  )
}

// The amount made, tidied for reading ("30 kg", not "29.999999 kg").
function roundMade(amount) {
  return Math.round(amount * 10) / 10
}

function SharedPosts({ posts, units }) {
  // Everyone holding food from this event's posts, e.g. "Hope Orphanage (20 kg of Biryani)".
  const holders = posts.flatMap((post) => (post.reservations || [])
    .filter((r) => r.coordinator)
    .map((r) => ({ id: r._id, name: r.coordinator.name, text: `${formatQuantity(r.quantity, r.unit, units)} of ${post.title}` })))

  return (
    <section aria-labelledby="leftovers-heading" className="card mt-6 px-5 py-4 sm:px-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="leftovers-heading" className="section-title">
          Leftover food shared: {posts.length} {posts.length === 1 ? 'post' : 'posts'}
        </h2>
        <Link to="/food/mine" className="link text-sm">See my food posts →</Link>
      </div>
      <ul className="mt-2 space-y-1 text-sm text-gray-800">
        {posts.map((post) => (
          <li key={post._id}>
            <strong>{post.title}</strong>: {formatQuantity(post.reservedQuantity, post.unit, units)} of{' '}
            {formatQuantity(post.quantity, post.unit, units)} reserved
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-gray-800">
        {holders.length > 0
          ? <>Reserved by {holders.map((h, i) => <span key={h.id}>{i > 0 && ', '}<strong>{h.name}</strong> ({h.text})</span>)}.</>
          : 'No orphanage or outreach group has reserved it yet.'}
      </p>
    </section>
  )
}
