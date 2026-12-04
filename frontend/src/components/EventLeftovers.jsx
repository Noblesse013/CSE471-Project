import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'

// On a completed event's page: the leftover food shared from this event (#24), how much is
// reserved and by whom (#28), with a link to all of the host's food posts. Shows nothing until
// the host has shared some food from this event.
export default function EventLeftovers({ eventId }) {
  const { units } = useFoodUnits()
  const [posts, setPosts] = useState(null)

  useEffect(() => {
    let active = true
    api('/api/food-listings/mine').then(
      ({ data }) => active && setPosts(data.filter((post) => String(post.eventId) === String(eventId))),
      () => active && setPosts([]), // just leave the section out; the posts page shows any error
    )
    return () => { active = false }
  }, [eventId])

  if (!posts || posts.length === 0) return null

  // Everyone holding food from this event's posts, e.g. "Hope Orphanage (20 kg of Biryani)".
  const holders = posts.flatMap((post) => (post.reservations || [])
    .filter((r) => r.coordinator)
    .map((r) => ({ id: r._id, name: r.coordinator.name, text: `${formatQuantity(r.quantity, r.unit, units)} of ${post.title}` })))

  return (
    <section aria-labelledby="leftovers-heading" className="mt-8 rounded-xl border border-emerald-200 bg-emerald-50 px-5 py-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="leftovers-heading" className="font-semibold text-emerald-950">
          🍲 Leftover food shared: {posts.length} {posts.length === 1 ? 'post' : 'posts'}
        </h2>
        <Link to="/food/mine" className="text-sm font-medium text-emerald-800 underline hover:text-emerald-950">See my food posts →</Link>
      </div>
      <ul className="mt-2 space-y-1 text-sm text-emerald-900">
        {posts.map((post) => (
          <li key={post._id}>
            <strong>{post.title}</strong>: {formatQuantity(post.reservedQuantity, post.unit, units)} of{' '}
            {formatQuantity(post.quantity, post.unit, units)} reserved
          </li>
        ))}
      </ul>
      <p className="mt-2 text-sm text-emerald-900">
        {holders.length > 0
          ? <>Reserved by {holders.map((h, i) => <span key={h.id}>{i > 0 && ', '}<strong>{h.name}</strong> ({h.text})</span>)}.</>
          : 'No orphanage or outreach group has reserved it yet.'}
      </p>
    </section>
  )
}
