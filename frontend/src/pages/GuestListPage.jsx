import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api } from '../lib/api.js'
import { labelFor, useDietaryTags } from '../lib/dietaryTags.js'
import { formatDhaka } from '../lib/events.js'

// /events/:id/guests: the host's guest list (#13). Counts at the top, every reply in a table,
// Yes / Maybe / No filters and a name search. Refreshes on its own every 20 seconds while the
// tab is visible, so new replies show up without reloading.
// Guests' emails and phone numbers only appear here (GET /api/events/:id/rsvps is owner-only).

const REFRESH_MS = 20000

const FILTERS = [
  { value: 'all', label: 'All' },
  { value: 'yes', label: 'Coming' },
  { value: 'maybe', label: 'Maybe' },
  { value: 'no', label: 'Not coming' },
]

const ANSWER_STYLES = {
  yes: { label: 'Coming', className: 'bg-emerald-100 text-emerald-800' },
  maybe: { label: 'Maybe', className: 'bg-amber-100 text-amber-800' },
  no: { label: 'Not coming', className: 'bg-gray-100 text-gray-700' },
}

const time = (date) => formatDhaka(date, { dateStyle: 'medium', timeStyle: 'short' })

export default function GuestListPage() {
  const { id } = useParams()
  const diets = useDietaryTags()
  const [event, setEvent] = useState(null)
  const [list, setList] = useState(null) // { summary, rsvps }
  const [error, setError] = useState(null)
  const [updatedAt, setUpdatedAt] = useState(null)
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')

  const loadReplies = useCallback(() => api(`/api/events/${id}/rsvps`).then(
    ({ data }) => {
      setList(data)
      setUpdatedAt(new Date())
      setError(null)
    },
    (err) => setError(err),
  ), [id])

  useEffect(() => {
    let active = true
    api(`/api/events/${id}`).then(
      ({ data }) => active && setEvent(data),
      (err) => active && setError(err),
    )
    return () => { active = false }
  }, [id])

  // First load, then every REFRESH_MS while the page is visible (no need to poll a hidden tab).
  useEffect(() => {
    loadReplies()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') loadReplies()
    }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') loadReplies() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [loadReplies])

  const notFound = error && (error.code === 'EVENT_NOT_FOUND' || error.code === 'INVALID_ID')
  if (notFound) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        <Link to="/dashboard/host" className="text-sm text-emerald-700 hover:underline">← My events</Link>
        <h1 className="mt-4 text-xl font-semibold text-gray-900">Event not found</h1>
      </main>
    )
  }
  if (!list) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10 text-gray-500">
        {error ? <p role="alert" className="text-red-700">Couldn&apos;t load the replies: {error.message}</p> : 'Loading the guest list…'}
      </main>
    )
  }

  const { summary } = list
  const counts = { all: list.rsvps.length, yes: 0, maybe: 0, no: 0 }
  for (const r of list.rsvps) counts[r.response] += 1
  const query = search.trim().toLowerCase()
  const shown = list.rsvps
    .filter((r) => filter === 'all' || r.response === filter)
    .filter((r) => !query || r.guestName.toLowerCase().includes(query) || r.contact.includes(query))
    .sort((a, b) => new Date(b.updatedAt) - new Date(a.updatedAt))

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <Link to={`/events/${id}`} className="text-sm text-emerald-700 hover:underline">← Back to the event</Link>
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Guest list</h1>
      {event && <p className="mt-1 text-gray-600">{event.title}</p>}

      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-live="polite">
        <Count label="Coming" value={summary.attending} />
        <Count label="Maybe" value={summary.maybe} />
        <Count label="Not coming" value={summary.declined} />
        <Count label="No reply yet" value={summary.awaitingReply} />
      </div>
      <p className="mt-2 text-xs text-gray-500">
        Counted in people ({summary.replies} {summary.replies === 1 ? 'reply' : 'replies'} for {summary.expectedGuests} expected guests).
        {updatedAt && <> Updated {updatedAt.toLocaleTimeString('en-GB', { timeZone: 'Asia/Dhaka' })}, refreshes every {REFRESH_MS / 1000} seconds.</>}
        {' '}
        <button type="button" onClick={loadReplies} className="font-medium text-emerald-700 hover:underline">Refresh now</button>
      </p>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">Couldn&apos;t refresh: {error.message}. Showing the last list.</p>}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="group" aria-label="Show replies">
          {FILTERS.map((f) => (
            <button
              key={f.value} type="button" onClick={() => setFilter(f.value)} aria-pressed={filter === f.value}
              className={`rounded-full border px-3 py-1 text-sm ${
                filter === f.value ? 'border-emerald-700 bg-emerald-700 text-white' : 'border-gray-300 text-gray-700 hover:bg-gray-50'
              }`}
            >
              {f.label} ({counts[f.value]})
            </button>
          ))}
        </div>
        <label className="text-sm">
          <span className="sr-only">Search guests</span>
          <input
            type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search name, email or phone"
            className="w-64 rounded-md border border-gray-300 px-3 py-1.5 text-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
          />
        </label>
      </div>

      {list.rsvps.length === 0 ? (
        <p className="mt-6 text-gray-600">No replies yet. Share the invitation link from the event page.</p>
      ) : shown.length === 0 ? (
        <p className="mt-6 text-gray-600">No guests match.</p>
      ) : (
        <div className="mt-4 overflow-x-auto rounded-xl border border-gray-200 bg-white">
          <table className="w-full min-w-[44rem] text-left text-sm">
            <thead className="border-b border-gray-200 bg-gray-50 text-gray-600">
              <tr>
                <th scope="col" className="px-4 py-2 font-medium">Guest</th>
                <th scope="col" className="px-4 py-2 font-medium">Answer</th>
                <th scope="col" className="px-4 py-2 text-right font-medium">People</th>
                <th scope="col" className="px-4 py-2 font-medium">Dietary needs</th>
                <th scope="col" className="px-4 py-2 font-medium">Replied (Dhaka time)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100">
              {shown.map((r) => {
                const answer = ANSWER_STYLES[r.response]
                const needs = [...r.dietaryNeeds.map((tag) => labelFor(tag, diets.tags)), ...(r.customDietaryNeeds || [])]
                const changed = new Date(r.updatedAt).getTime() - new Date(r.respondedAt).getTime() > 1000
                return (
                  <tr key={r._id}>
                    <td className="px-4 py-2">
                      <span className="font-medium text-gray-900">{r.guestName}</span>
                      <span className="block text-xs text-gray-500">{r.contact}</span>
                    </td>
                    <td className="px-4 py-2">
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${answer.className}`}>{answer.label}</span>
                    </td>
                    <td className="px-4 py-2 text-right text-gray-900">{r.partySize}</td>
                    <td className="px-4 py-2 text-gray-700">{needs.length ? needs.join(', ') : <span className="text-gray-400">None</span>}</td>
                    <td className="px-4 py-2 text-gray-700">
                      {time(r.updatedAt)}
                      {changed && <span className="block text-xs text-gray-500">changed; first replied {time(r.respondedAt)}</span>}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
    </main>
  )
}

function Count({ label, value }) {
  return (
    <div className="rounded-lg border border-gray-200 bg-white px-4 py-3">
      <p className="text-2xl font-semibold text-gray-900">{value}</p>
      <p className="text-sm text-gray-600">{label}</p>
    </div>
  )
}
