import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { NoteBox } from './ContextCard.jsx'
import DietChips from './DietChips.jsx'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }

// #27 The donors' food that suits one request, best first, each with why it matched.
// `renderAction(match)` lets #28 put a Reserve button on each card. `refreshKey` reloads the list.
export default function SuggestedFood({ requestId, renderAction, refreshKey = 0 }) {
  const { units } = useFoodUnits()
  const [state, setState] = useState({ loading: true, matches: [], skipped: [], maxDistanceKm: null, error: '' })
  const { hash } = useLocation()
  const sectionRef = useRef(null)

  // The dashboard links here with #suggested-food: scroll to the suggestions once they've loaded.
  useEffect(() => {
    if (!state.loading && hash === '#suggested-food' && sectionRef.current) {
      sectionRef.current.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }, [state.loading, hash])

  useEffect(() => {
    let active = true
    api(`/api/food-requests/${requestId}/matches`).then(
      (body) => active && setState({
        loading: false, matches: body.data, skipped: body.skipped, maxDistanceKm: body.maxDistanceKm, error: '',
      }),
      (error) => active && setState({ loading: false, matches: [], skipped: [], maxDistanceKm: null, error: error.message }),
    )
    return () => { active = false }
  }, [requestId, refreshKey])

  return (
    <section id="suggested-food" ref={sectionRef} className="scroll-mt-20 rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-5 py-4">
        <h2 className="text-lg font-semibold text-gray-900">Suggested food</h2>
        <p className="mt-0.5 text-sm text-gray-600">
          Best match first: right diet, enough food, close by, and pickup before your deadline.
        </p>
      </div>

      {state.loading && <p className="px-5 py-6 text-sm text-gray-500">Finding food…</p>}
      {state.error && <div className="p-5"><NoteBox tone="red" title="Couldn't load suggestions">{state.error}</NoteBox></div>}

      {!state.loading && !state.error && state.matches.length === 0 && (
        <div className="p-5">
          <NoteBox tone="amber" title="No matches yet">
            <p>No open food post fits this request right now. New posts are checked every time you open this page.</p>
            {state.skipped.length > 0 && (
              <ul className="mt-2 list-disc pl-5">
                {state.skipped.map((item) => (
                  <li key={item.reason}>
                    {item.count} {item.count === 1 ? 'post' : 'posts'} {item.message}
                    {item.reason === 'distance' && state.maxDistanceKm ? ` (more than ${state.maxDistanceKm} km)` : ''}
                  </li>
                ))}
              </ul>
            )}
          </NoteBox>
        </div>
      )}

      {state.matches.length > 0 && (
        <ol className="divide-y divide-gray-100">
          {state.matches.map((match, index) => {
            const post = match.listing
            return (
              <li key={post._id} className="grid gap-4 px-5 py-4 md:grid-cols-[minmax(0,1fr)_auto] md:items-start">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {index === 0 && (
                      <span className="rounded-full bg-emerald-700 px-2 py-0.5 text-xs font-semibold text-white">Best match</span>
                    )}
                    <h3 className="font-semibold text-gray-900">{post.title}</h3>
                    <span className="text-xs text-gray-500">score {match.score}</span>
                  </div>
                  <p className="mt-1 text-sm text-emerald-800">{match.reasons.join(' · ')}</p>
                  <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                    <div>
                      <dt className="text-xs text-gray-500">Left to reserve</dt>
                      <dd className="font-medium text-gray-900">{formatQuantity(post.remainingQuantity, post.unit, units)}</dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-500">Pickup window (BST)</dt>
                      <dd className="font-medium text-gray-900">
                        {formatDhaka(post.pickupStart, TIME)} – {formatDhaka(post.pickupEnd, TIME)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-xs text-gray-500">Pickup from</dt>
                      <dd className="font-medium text-gray-900">{post.pickupLocation.address}</dd>
                    </div>
                  </dl>
                  <div className="mt-2"><DietChips tags={post.dietaryTags} empty="No diet tags" /></div>
                  {post.description && <p className="mt-2 text-sm text-gray-600">{post.description}</p>}
                </div>
                {renderAction && <div className="md:w-56">{renderAction(match)}</div>}
              </li>
            )
          })}
        </ol>
      )}
    </section>
  )
}
