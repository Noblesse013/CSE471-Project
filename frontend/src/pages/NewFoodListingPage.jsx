import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import FoodListingForm from '../components/FoodListingForm.jsx'
import { Polaroid } from '../components/Photo.jsx'
import { PAGE_PHOTOS } from '../lib/photos.js'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity } from '../lib/quantity.js'
import { prefillFrom } from '../lib/leftovers.js'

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
  // From the leftovers helper on an event's page: one dish, its likely amount and the venue.
  const [prefill] = useState(() => prefillFrom(searchParams))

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
      <main className="page-form">
        <div className="card bg-leaf-light/40 p-6 sm:p-8">
          <p className="eyebrow">Thank you</p>
          <h1 className="page-title mt-1">Surplus food posted</h1>
          <p className="mt-3 text-sm text-gray-800">
            <strong>{posted.title}</strong> ({formatQuantity(posted.quantity, posted.unit)}) can be picked up until{' '}
            {formatDhaka(posted.pickupEnd)}.
          </p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => setPosted(null)}
              className="btn btn-primary"
            >
              Post more food
            </button>
            {/* A donor's dashboard IS their food posts, so they get one button; a host's dashboard is their events. */}
            <Link
              to={user.role === 'donor' ? '/dashboard/donor' : '/food/mine'}
              className="btn btn-secondary"
            >
              See my food posts
            </Link>
            {user.role !== 'donor' && (
              <Link
                to={`/dashboard/${user.role}`}
                className="btn btn-secondary"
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
    <main className="page-form">
      <Link to={`/dashboard/${user.role}`} className="link text-sm">← Dashboard</Link>
      <div className="mt-2 flex items-start justify-between gap-6">
        <div>
          <h1 className="page-title">Share surplus food</h1>
          <p className="mt-1 text-sm text-gray-600">
            {isHost
              ? 'Food left over from one of your completed events can be shared with coordinators nearby.'
              : 'Tell coordinators what food you have, how much, and when it can be picked up.'}
          </p>
        </div>
        <div aria-hidden="true" className="-mb-4 hidden w-40 shrink-0 sm:block">
          <Polaroid srcs={PAGE_PHOTOS.foodPost} className="rotate-3" />
        </div>
      </div>
      {prefill && (
        <p className="alert mt-5 border-2 border-ink bg-leaf-light text-sm text-ink" role="status">
          Filled in from your event's menu: <strong>{prefill.title}</strong>. Check the amount, then pick the
          pickup point on the map.
        </p>
      )}
      <div className="card mt-6 p-6">
        <FoodListingForm
          prefill={prefill}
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
