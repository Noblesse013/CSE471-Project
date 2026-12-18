import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import AiBudgetOptions from '../components/AiBudgetOptions.jsx'
import AiFoodPlan from '../components/AiFoodPlan.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import EventFinance from '../components/EventFinance.jsx'
import EventLeftovers from '../components/EventLeftovers.jsx'
import EventStatusActions from '../components/EventStatusActions.jsx'
import { EventAlerts, EventKpis } from '../components/EventInsights.jsx'
import InvitationPanel from '../components/InvitationPanel.jsx'
import { DietarySummaryCard, MenuDiets } from '../components/DietarySection.jsx'
import MenuBudget from '../components/MenuBudget.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { useDietaryTags } from '../lib/dietaryTags.js'
import { eventAlerts } from '../lib/eventInsights.js'
import { EVENT_TYPE_LABELS, LOCKED_STATUSES, formatDhaka, formatTaka } from '../lib/events.js'
import { useNow } from '../lib/useNow.js'

export default function EventDetailsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [event, setEvent] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [notice, setNotice] = useState(location.state && location.state.notice)
  const [foodPlan, setFoodPlan] = useState(undefined)
  const [budget, setBudget] = useState(null)
  const [budgetLoaded, setBudgetLoaded] = useState(false)
  const [financesKey, setFinancesKey] = useState(0)
  // The invitation link only comes with GET /api/events/:id (owner only), so it's kept apart from
  // `event`, which other actions replace with their own responses.
  const [sharePath, setSharePath] = useState(null)
  const diets = useDietaryTags()
  const now = useNow()

  useEffect(() => {
    let active = true
    api(`/api/events/${id}`).then(
      ({ data }) => {
        if (!active) return
        setEvent(data)
        setSharePath(data.sharePath || null)
      },
      (error) => active && setLoadError(error),
    )
    return () => { active = false }
  }, [id])

  useEffect(() => {
    if (!event) return
    let active = true
    api(`/api/events/${id}/food-plan`).then(
      ({ data }) => active && setFoodPlan(data),
      () => active && setFoodPlan(null),
    )
    return () => { active = false }
  }, [event, id])

  useEffect(() => {
    if (!event) return
    let active = true
    api(`/api/events/${id}/expenses`).then(
      ({ budget: summary }) => {
        if (!active) return
        setBudget(summary || null)
        setBudgetLoaded(true)
      },
      () => {
        if (!active) return
        setBudget(null)
        setBudgetLoaded(true)
      },
    )
    return () => { active = false }
  }, [event, id, financesKey])

  async function decideFoodPlan(action) {
    try {
      const path = action === 'accept'
        ? `/api/events/${id}/food-plan`
        : `/api/events/${id}/food-plan/reject`
      const method = action === 'accept' ? 'PATCH' : 'POST'
      const { data, message } = await api(path, { method, body: {} })
      setFoodPlan(data)
      setNotice(message)
    } catch (error) {
      setNotice(error.message)
    }
  }

  if (loadError) {
    const notFound = loadError.code === 'EVENT_NOT_FOUND' || loadError.code === 'INVALID_ID'
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <Link to="/dashboard/host" className="text-sm text-emerald-700 hover:underline">← My events</Link>
        <h1 className="mt-4 text-xl font-semibold text-gray-900">{notFound ? 'Event not found' : 'Couldn’t load the event'}</h1>
        <p className="mt-2 text-gray-600">{notFound ? 'It may have been deleted, or it belongs to another host.' : loadError.message}</p>
      </main>
    )
  }
  if (!event) return <main className="mx-auto max-w-3xl px-4 py-10 text-gray-500">Loading…</main>

  const locked = LOCKED_STATUSES.includes(event.status)
  const rsvp = event.rsvpSummary

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <Link to="/dashboard/host" className="text-sm text-emerald-700 hover:underline">← My events</Link>

      {notice && <p role="status" className="mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <header className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold text-gray-900">{event.title}</h1>
            <StatusBadge status={event.status} />
          </div>
          <p className="mt-1 text-gray-600">{EVENT_TYPE_LABELS[event.eventType] || event.eventType}</p>
        </div>
        <div className="flex flex-wrap gap-3">
          <EventStatusActions event={event} onChanged={(updated, message) => { setEvent(updated); setNotice(message) }} />
          {event.status === 'completed' && (
            <Link
              to={`/food/new?eventId=${id}`}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Share leftover food
            </Link>
          )}
          <Link to={`/events/${id}/report`} className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
            Report
          </Link>
          {!locked && (
            <>
              <Link to={`/events/${id}/edit`} className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
                Edit
              </Link>
              <DeleteButton event={event} onCancelled={(updated, message) => { setEvent(updated); setNotice(message) }} navigate={navigate} />
            </>
          )}
        </div>
      </header>

      {event.status === 'cancelled' && event.cancellationReason && (
        <p className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">Cancelled: {event.cancellationReason}</p>
      )}

      <EventKpis event={event} spent={budget ? budget.spent : null} spentLoaded={budgetLoaded} foodPlan={foodPlan} />
      <EventAlerts alerts={eventAlerts(event, { spent: budget ? budget.spent : null, now })} />

      <dl className="mt-8 grid gap-x-6 gap-y-4 rounded-xl border border-gray-200 bg-white p-6 sm:grid-cols-2">
        <Detail label="When (Dhaka time)">{formatDhaka(event.eventDate)}</Detail>
        <Detail label="Where">{event.venue}, {event.division}</Detail>
        <Detail label="Guests expected">{event.guestCount}</Detail>
        <Detail label="Budget">{formatTaka(event.budget)}</Detail>
        <Detail label="Organizers">{event.organizers.join(', ')}</Detail>
        <Detail label="Created">{formatDhaka(event.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</Detail>
      </dl>

      {event.status === 'completed' && <EventLeftovers eventId={event._id} />}

      <InvitationPanel
        event={event}
        sharePath={sharePath}
        locked={locked}
        onLinkChanged={(path, message) => { setSharePath(path); setNotice(message) }}
      />

      <section className="mt-8" aria-labelledby="rsvp-heading">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="rsvp-heading" className="text-lg font-semibold text-gray-900">Replies</h2>
          <Link to={`/events/${id}/guests`} className="text-sm font-medium text-emerald-700 hover:underline">
            Guest list ({rsvp.replies}) →
          </Link>
        </div>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <Count label="Coming" value={rsvp.attending} />
          <Count label="Maybe" value={rsvp.maybe} />
          <Count label="Not coming" value={rsvp.declined} />
          <Count label="No reply yet" value={rsvp.awaitingReply} />
        </div>
        <p className="mt-2 text-xs text-gray-500">Counted in people, including the guests each reply brings.</p>
      </section>

      {foodPlan && foodPlan.needsUpdate && !locked && (
        <section role="alert" className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4">
          <h2 className="font-semibold text-amber-950">Guest count changed</h2>
          <p className="mt-1 text-sm text-amber-900">
            The confirmed/replied attendance suggests a plan for {foodPlan.headcount} guests.
            Estimated cost: {formatTaka(foodPlan.totalEstimatedCost)}.
          </p>
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => decideFoodPlan('accept')} className="rounded-md bg-emerald-700 px-3 py-1.5 text-sm font-medium text-white">Accept</button>
            <button type="button" onClick={() => decideFoodPlan('reject')} className="rounded-md border border-amber-400 px-3 py-1.5 text-sm text-amber-900">Reject</button>
          </div>
        </section>
      )}

      <MenuBudget
        event={event}
        locked={locked}
        onSaved={(updated, message) => { setEvent(updated); setNotice(message) }}
      />

      {!locked && (
        <>
          <AiFoodPlan event={event} onApplied={(updated, message) => { setEvent(updated); setNotice(message) }} />
          <AiBudgetOptions event={event} onApplied={(updated, message) => { setEvent(updated); setNotice(message) }} />
        </>
      )}
      <EventFinance event={event} onFinancesChanged={() => setFinancesKey((key) => key + 1)} />

      <DietarySummaryCard summary={event.dietarySummary} hasMenu={event.menu.length > 0} />
      <MenuDiets
        event={event}
        tags={diets.tags}
        locked={locked}
        onSaved={(updated, message) => { setEvent(updated); setNotice(message) }}
      />
    </main>
  )
}

function Detail({ label, children }) {
  return (
    <div>
      <dt className="text-sm text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-gray-900">{children}</dd>
    </div>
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

// A draft nobody replied to is really deleted. Anything else is cancelled instead, so guests'
// replies are kept (the backend decides; the dialog explains which will happen).
function DeleteButton({ event, onCancelled, navigate }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const willDelete = event.status === 'draft' && event.rsvpSummary.replies === 0

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      const body = !willDelete && reason.trim() ? { reason: reason.trim() } : {}
      const { data, message } = await api(`/api/events/${event._id}`, { method: 'DELETE', body })
      if (data.deleted) {
        navigate('/dashboard/host', { replace: true, state: { notice: message } })
        return
      }
      setOpen(false)
      setBusy(false)
      onCancelled(data, message)
    } catch (err) {
      setError(err.code === 'STATUS_CHANGED' || err.code === 'EVENT_CHANGED'
        ? 'This event was changed somewhere else. Reload the page and try again.'
        : err.message)
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(''); setOpen(true) }}
        className="rounded-md border border-red-300 px-4 py-2 text-sm text-red-700 hover:bg-red-50"
      >
        Delete
      </button>
      <ConfirmDialog
        open={open}
        title={willDelete ? 'Delete this event?' : 'Cancel this event instead?'}
        confirmLabel={willDelete ? 'Delete event' : 'Cancel event'}
        danger
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        {willDelete ? (
          <p>
            <strong>{event.title}</strong> will be deleted for good, together with its expenses and contributions.
            This can&apos;t be undone.
          </p>
        ) : (
          <>
            <p>
              {event.rsvpSummary.replies > 0
                ? `${event.rsvpSummary.replies} ${event.rsvpSummary.replies === 1 ? 'guest has' : 'guests have'} already replied`
                : 'This event is already published'}
              , so it can&apos;t be deleted. It will be <strong>cancelled</strong> instead, and the replies are kept.
            </p>
            <label className="block">
              <span className="text-sm font-medium text-gray-800">Reason (optional, guests may see it)</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                disabled={busy}
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
              />
            </label>
          </>
        )}
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </ConfirmDialog>
    </>
  )
}
