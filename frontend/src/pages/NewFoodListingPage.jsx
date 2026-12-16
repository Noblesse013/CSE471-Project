import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import FoodListingForm from '../components/FoodListingForm.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity } from '../lib/quantity.js'

// /food/new: post surplus food (#24). Donors post any extra food; hosts share leftovers from
// one of their completed events (#23).
export default function NewFoodListingPage() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const isHost = user.role === 'host'
  const [events, setEvents] = useState(null)
  const [eventsError, setEventsError] = useState('')
  const [posted, setPosted] = useState(null)

  useEffect(() => {
    if (!isHost) return undefined
    let active = true
    api('/api/events?status=completed').then(
      ({ data }) => active && setEvents(data),
      (error) => active && setEventsError(error.message),
    )
    return () => { active = false }
  }, [isHost])

  async function create(body) {
    const { data } = await api('/api/food-listings', { method: 'POST', body })
    setPosted(data)
  }

  if (posted) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-6">
          <h1 className="text-xl font-semibold text-emerald-950">Surplus food posted</h1>
          <p className="mt-2 text-sm text-emerald-900">
            <strong>{posted.title}</strong> ({formatQuantity(posted.quantity, posted.unit)}) can be picked up until{' '}
            {formatDhaka(posted.pickupEnd)}.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setPosted(null)}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Post more food
            </button>
            {/* A donor's dashboard IS their food posts, so they get one button; a host's dashboard is their events. */}
            <Link
              to={user.role === 'donor' ? '/dashboard/donor' : '/food/mine'}
              className="rounded-md border border-emerald-300 px-4 py-2 text-sm text-emerald-900 hover:bg-emerald-100"
            >
              See my food posts
            </Link>
            {user.role !== 'donor' && (
              <Link
                to={`/dashboard/${user.role}`}
                className="rounded-md border border-emerald-300 px-4 py-2 text-sm text-emerald-900 hover:bg-emerald-100"
              >
                Back to dashboard
              </Link>
            )}
          </div>
        </div>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Link to={`/dashboard/${user.role}`} className="text-sm text-emerald-700 hover:underline">← Dashboard</Link>
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Share surplus food</h1>
      <p className="mt-1 text-sm text-gray-600">
        {isHost
          ? 'Food left over from one of your completed events can be shared with coordinators nearby.'
          : 'Tell coordinators what food you have, how much, and when it can be picked up.'}
      </p>
      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <FoodListingForm
          requiresEvent={isHost}
          hostEvents={events}
          hostEventsError={eventsError}
          initialEventId={searchParams.get('eventId') || ''}
          onSubmit={create}
          onCancel={() => navigate(`/dashboard/${user.role}`)}
        />
      </div>
    </main>
  )
}
