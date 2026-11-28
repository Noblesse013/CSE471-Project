import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { EVENT_TYPE_LABELS, formatDhaka } from '../lib/events.js'

// The host's dashboard (/dashboard/host): their own events, upcoming and past.
export default function MyEventsPage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const notice = location.state && location.state.notice
  const [events, setEvents] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [leaving, setLeaving] = useState(false)
  const [logoutError, setLogoutError] = useState('')

  useEffect(() => {
    let active = true
    Promise.all([api('/api/events?when=upcoming'), api('/api/events?when=past')]).then(
      ([upcoming, past]) => {
        if (!active) return
        setEvents({ upcoming: upcoming.data, past: past.data })
        setLoadError('')
      },
      (error) => active && setLoadError(error.message),
    )
    return () => { active = false }
  }, [attempt])

  async function handleLogout() {
    setLeaving(true)
    setLogoutError('')
    try {
      await logout()
      navigate('/', { replace: true })
    } catch (error) {
      setLogoutError(`Couldn't log out: ${error.message}`)
      setLeaving(false)
    }
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm text-gray-500">Event Host dashboard</p>
          <h1 className="text-2xl font-semibold text-gray-900">Hello, {user.name}</h1>
        </div>
        <div className="flex gap-3">
          <Link to="/events/new" className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800">
            + Create event
          </Link>
          <button
            onClick={handleLogout}
            disabled={leaving}
            className="rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60"
          >
            {leaving ? 'Logging out…' : 'Log out'}
          </button>
        </div>
      </header>

      {logoutError && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{logoutError}</p>}
      {notice && <p role="status" className="mt-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {loadError && (
        <div role="alert" className="mt-8 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
          Couldn&apos;t load your events: {loadError}
          <button onClick={() => setAttempt((n) => n + 1)} className="ml-2 font-medium underline">Try again</button>
        </div>
      )}
      {!events && !loadError && <p className="mt-8 text-gray-500">Loading your events…</p>}

      {events && (
        <>
          <EventList
            title="Upcoming"
            events={events.upcoming}
            empty={<>No upcoming events. <Link to="/events/new" className="font-medium text-emerald-700 underline">Create your first event</Link>.</>}
          />
          <EventList title="Past" events={events.past} empty="Events appear here after their date has passed." />
        </>
      )}
    </main>
  )
}

function EventList({ title, events, empty }) {
  return (
    <section className="mt-10" aria-labelledby={`${title}-heading`}>
      <h2 id={`${title}-heading`} className="text-lg font-semibold text-gray-900">
        {title} <span className="text-sm font-normal text-gray-500">({events.length})</span>
      </h2>
      {events.length === 0 ? (
        <p className="mt-3 text-sm text-gray-600">{empty}</p>
      ) : (
        <ul className="mt-3 divide-y divide-gray-200 rounded-lg border border-gray-200 bg-white">
          {events.map((event) => (
            <li key={event._id}>
              <Link to={`/events/${event._id}`} className="block px-4 py-3 hover:bg-gray-50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-medium text-gray-900">{event.title}</span>
                  <StatusBadge status={event.status} />
                </div>
                <p className="mt-1 text-sm text-gray-600">
                  {formatDhaka(event.eventDate, { dateStyle: 'medium', timeStyle: 'short' })}
                  {' · '}{event.venue}, {event.division}
                  {' · '}{event.guestCount} guests
                  {' · '}{EVENT_TYPE_LABELS[event.eventType] || event.eventType}
                </p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
