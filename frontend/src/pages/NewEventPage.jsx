import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import EventForm from '../components/EventForm.jsx'
import { api } from '../lib/api.js'
import { eventFormValues } from '../lib/events.js'

export default function NewEventPage() {
  const { user } = useAuth()
  const navigate = useNavigate()

  async function create(body) {
    const { data } = await api('/api/events', { method: 'POST', body })
    navigate(`/events/${data._id}`, { replace: true, state: { notice: 'Event created as a draft.' } })
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Link to="/dashboard/host" className="text-sm text-emerald-700 hover:underline">← My events</Link>
      <h1 className="mt-2 text-2xl font-semibold text-gray-900">Create an event</h1>
      <p className="mt-1 text-sm text-gray-600">It starts as a draft. You can add the menu and invitation later.</p>
      <div className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <EventForm
          initialValues={eventFormValues(null, { organizerName: user.name })}
          submitLabel="Create event"
          savingLabel="Creating…"
          onSubmit={create}
          onCancel={() => navigate('/dashboard/host')}
        />
      </div>
    </main>
  )
}
