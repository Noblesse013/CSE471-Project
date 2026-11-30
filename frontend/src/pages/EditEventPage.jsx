import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import EventForm from '../components/EventForm.jsx'
import { api } from '../lib/api.js'
import { LOCKED_STATUSES, eventFormValues } from '../lib/events.js'

export default function EditEventPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const [event, setEvent] = useState(null)
  const [loadError, setLoadError] = useState(null)

  useEffect(() => {
    let active = true
    api(`/api/events/${id}`).then(
      ({ data }) => active && setEvent(data),
      (error) => active && setLoadError(error),
    )
    return () => { active = false }
  }, [id])

  // `version` lets the server refuse the save if the event changed since this page loaded (another tab).
  async function save(body) {
    await api(`/api/events/${id}`, { method: 'PATCH', body: { ...body, version: event.__v } })
    navigate(`/events/${id}`, { replace: true, state: { notice: 'Changes saved.' } })
  }

  const back = <Link to={`/events/${id}`} className="text-sm text-emerald-700 hover:underline">← Back to the event</Link>

  if (loadError) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Link to="/dashboard/host" className="text-sm text-emerald-700 hover:underline">← My events</Link>
        <p role="alert" className="mt-4 text-gray-700">
          {loadError.code === 'EVENT_NOT_FOUND' || loadError.code === 'INVALID_ID' ? 'Event not found.' : loadError.message}
        </p>
      </main>
    )
  }
  if (!event) return <main className="mx-auto max-w-2xl px-4 py-10 text-gray-500">Loading…</main>

  if (LOCKED_STATUSES.includes(event.status)) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        {back}
        <p className="mt-4 text-gray-700">This event is {event.status} and can no longer be edited.</p>
      </main>
    )
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      {back}
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Edit event</h1>
      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <EventForm
          initialValues={eventFormValues(event)}
          editing
          submitLabel="Save changes"
          savingLabel="Saving…"
          onSubmit={save}
          onCancel={() => navigate(`/events/${id}`)}
        />
      </div>
    </main>
  )
}
