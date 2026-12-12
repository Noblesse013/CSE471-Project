import { useCallback, useEffect, useState } from 'react'
import { Link, useLocation, useParams } from 'react-router-dom'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { NoteBox } from '../components/ContextCard.jsx'
import { Notice, PRIMARY_BUTTON, SECONDARY_BUTTON } from '../components/Dashboard.jsx'
import FoodOutcomeCard from '../components/FoodOutcomeCard.jsx'
import LoadError from '../components/LoadError.jsx'
import PageHeading from '../components/PageHeading.jsx'
import PickupJourney from '../components/PickupJourney.jsx'
import PickupStatusBadge, { AvailabilityBadge } from '../components/PickupStatusBadge.jsx'
import { api } from '../lib/api.js'
import { formatDhaka, fromDhakaInput, toDhakaInput } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { useNow } from '../lib/useNow.js'
import {
  ACTIVE_STATUSES, FINISHED_STATUSES, NEXT_STATUS, PROBLEM_LABELS, describeActivity, formatDateTime, formatTime,
  formatWindow, isDelayed, pickupRef,
} from '../lib/pickups.js'

// /pickups/:id: Pickup Tracking (#83-#85), laid out like the mockups (Figma): the pickup journey with
// its actions (Update progress, Report delay, Assign collector, Cancel pickup), then the pickup and
// destination details beside the latest update and the full activity history.

const CARD = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm'
const DANGER_BUTTON = 'rounded-md bg-red-50 px-4 py-2.5 text-sm font-medium text-red-700 hover:bg-red-100 disabled:opacity-60'
const OUTLINE_BUTTON = 'inline-flex items-center gap-1.5 rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm font-medium text-emerald-800 hover:bg-gray-50'
const INPUT = 'mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700'
const VEHICLES = { on_foot: 'On foot', bicycle: 'Bicycle', motorbike: 'Motorbike', car: 'Car', van: 'Van' }
const REFRESH_MS = 20000
const MODES = ['progress', 'delay', 'cancel', 'assign']

export default function PickupTrackingPage() {
  const { id } = useParams()
  const location = useLocation()
  const { units } = useFoodUnits()
  const [pickup, setPickup] = useState(null)
  const [loadError, setLoadError] = useState(null)
  // Which action panel is open: 'progress' | 'delay' | 'cancel' | 'assign' | ''. A link can open one (#assign).
  const [mode, setMode] = useState(() => (MODES.includes(location.hash.slice(1)) ? location.hash.slice(1) : ''))
  const [notice, setNotice] = useState('')

  const load = useCallback(() => api(`/api/pickups/${id}`).then(
    ({ data }) => { setPickup(data.pickup); setLoadError(null) },
    (error) => setLoadError(error),
  ), [id])

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      // Don't reload under an open form: the panel's choices depend on the status it opened with.
      if (document.visibilityState === 'visible' && !mode) load()
    }, REFRESH_MS)
    return () => clearInterval(timer)
  }, [load, mode])

  async function done(message) {
    setMode('')
    setNotice(message)
    await load()
  }

  if (loadError) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-10">
        <LoadError error={loadError} onRetry={load} what="this pickup" />
        <Link to="/pickups" className="mt-4 inline-block text-sm text-emerald-700 hover:underline">← Pickup dashboard</Link>
      </main>
    )
  }
  if (!pickup) return <main className="mx-auto max-w-6xl px-4 py-10 text-sm text-gray-500">Loading…</main>

  const amount = formatQuantity(pickup.quantity, pickup.unit, units)
  const finished = FINISHED_STATUSES.includes(pickup.status)
  const active = ACTIVE_STATUSES.includes(pickup.status)
  const next = NEXT_STATUS[pickup.status]
  const canAssign = ['pending', 'assigned'].includes(pickup.status)
  const expectedArrival = pickup.revisedArrivalTime
    || (pickup.scheduledPickupTime && new Date(new Date(pickup.scheduledPickupTime).getTime() + (pickup.estimatedTravelMinutes || 45) * 60000))
  const requestId = pickup.reservation && pickup.reservation.request
  const problems = (pickup.activity || []).filter((event) => event.type === 'problem_reported')
  const latestProblem = problems[problems.length - 1]
  const toggle = (name) => { setNotice(''); setMode((current) => (current === name ? '' : name)) }

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-gray-50">
    <main className="mx-auto max-w-6xl px-4 py-10">
      <Link to="/pickups" className="text-sm text-emerald-700 hover:underline">← Pickup dashboard</Link>
      <div className="mt-3">
        <PageHeading
          eyebrow="Pickup coordination"
          title="Pickup Tracking"
          subtitle={`${pickupRef(pickup)} · Follow the handover without losing the update history.`}
        />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-sm text-gray-600">
        <PickupStatusBadge status={pickup.status} />
        {isDelayed(pickup) && <PickupStatusBadge status="delayed" />}
        {pickup.late && <PickupStatusBadge status="late" />}
        <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-700">{pickupRef(pickup)}</span>
        <span>{formatDhaka(pickup.pickupWindowStart || pickup.scheduledPickupTime, { dateStyle: 'medium' })} · All times BST</span>
      </div>

      <Notice>{notice}</Notice>

      {/* #87 The collector's latest problem report, right at the top so the coordinator acts on it. */}
      {latestProblem && (
        <div className="mt-5">
          <NoteBox tone="red" title={`Problem reported · ${PROBLEM_LABELS[latestProblem.problemType] || 'Other problem'}`}>
            {latestProblem.note}
            <span className="mt-1 block text-xs">
              {formatDateTime(latestProblem.at)} BST
              {latestProblem.actor && latestProblem.actor.name ? ` · reported by ${latestProblem.actor.name}` : ''}
              {problems.length > 1 ? ` · ${problems.length} reports in total, all kept in the history below.` : ''}
            </span>
          </NoteBox>
        </div>
      )}

      {/* Pickup journey + actions */}
      <section className={`mt-6 ${CARD}`}>
        <h2 className="text-lg font-semibold text-gray-900">Pickup journey</h2>
        <p className="mt-0.5 text-sm text-gray-600">{amount} · {pickup.foodName} → {pickup.destination}</p>
        <PickupJourney pickup={pickup} showCollector expectedArrival={active || pickup.status === 'pending' ? expectedArrival : null} />

        {isDelayed(pickup) && (
          <div className="mt-5"><NoteBox tone="amber" title={`Delayed · revised ETA ${formatTime(pickup.revisedArrivalTime)} BST`}>
            The original pickup window and the history stay as they were.
          </NoteBox></div>
        )}
        {pickup.status === 'cancelled' && (
          <div className="mt-5"><NoteBox tone="red" title="Pickup cancelled">
            {pickup.cancellationReason ? `Reason: ${pickup.cancellationReason}. ` : ''}It is not counted as a completed delivery. The history is kept below.
          </NoteBox></div>
        )}
        {pickup.status === 'delivered' && (
          <div className="mt-5"><NoteBox title={`Delivered${pickup.deliveredAt ? ` · ${formatTime(pickup.deliveredAt)} BST` : ''}`}>
            Physical delivery is recorded. The receiving coordinator records the amount received and accepted separately.
          </NoteBox></div>
        )}

        {!finished && (
          <div className="mt-6 flex flex-wrap gap-3">
            {next && (
              <button type="button" onClick={() => toggle('progress')} className={`inline-flex items-center gap-1.5 ${PRIMARY_BUTTON}`} aria-expanded={mode === 'progress'}>
                <RefreshIcon /> Update Progress
              </button>
            )}
            {canAssign && (
              <button type="button" onClick={() => toggle('assign')} className={pickup.status === 'pending' ? `inline-flex items-center gap-1.5 ${PRIMARY_BUTTON}` : OUTLINE_BUTTON} aria-expanded={mode === 'assign'}>
                <PersonIcon /> {pickup.collector ? 'Reassign Collector' : 'Assign Collector'}
              </button>
            )}
            {active && (
              <button type="button" onClick={() => toggle('delay')} className={OUTLINE_BUTTON} aria-expanded={mode === 'delay'}>
                <ClockIcon /> Report Delay
              </button>
            )}
            <button type="button" onClick={() => toggle('cancel')} className={DANGER_BUTTON} aria-expanded={mode === 'cancel'}>
              Cancel Pickup
            </button>
          </div>
        )}

        {mode === 'progress' && next && <ProgressForm pickup={pickup} next={next} amount={amount} onDone={done} onClose={() => setMode('')} />}
        {mode === 'assign' && canAssign && <AssignForm pickup={pickup} amount={amount} onDone={done} onClose={() => setMode('')} />}
        {mode === 'delay' && active && <DelayForm pickup={pickup} onDone={done} onClose={() => setMode('')} />}
        {mode === 'cancel' && !finished && <CancelForm pickup={pickup} amount={amount} onDone={done} onClose={() => setMode('')} />}
      </section>

      {/* #99 What happened to the food after delivery. */}
      {pickup.status === 'delivered' && (
        <div className="mt-6"><FoodOutcomeCard pickupId={pickup._id} units={units} refreshKey={pickup.updatedAt} /></div>
      )}

      <div className="mt-6 grid items-start gap-6 lg:grid-cols-5">
        <section className={`lg:col-span-3 ${CARD}`}>
          <h2 className="text-lg font-semibold text-gray-900">Pickup and destination</h2>
          <dl className="mt-4 grid gap-4 sm:grid-cols-2">
            <Detail label="Collector" value={pickup.collector ? `${pickup.collector.name}${pickup.collector.phone ? ` · ${pickup.collector.phone}` : ''}` : 'Not assigned yet'}
              detail={pickup.collector && VEHICLES[pickup.collector.vehicleType]} />
            <Detail label="Food" value={`${amount} · ${pickup.foodName}`} />
            <Detail label="Pickup address" value={pickup.pickupLocation} />
            <Detail label="Pickup window" value={formatWindow(pickup) ? `${formatWindow(pickup)} BST` : 'Not set'} />
            <Detail label="Destination" value={pickup.destination} />
            <Detail label="Scheduled pickup" value={`${formatDateTime(pickup.scheduledPickupTime)} BST`}
              detail={expectedArrival && !finished ? `Expected arrival ${formatTime(expectedArrival)}` : undefined} />
            {pickup.instructions && <div className="sm:col-span-2"><Detail label="Instructions for the collector" value={pickup.instructions} /></div>}
          </dl>
          {requestId && (
            <Link to={`/food/requests/${requestId}`} className="mt-5 inline-block text-sm font-medium text-emerald-700 hover:underline">Open the food request →</Link>
          )}
        </section>

        <div className="space-y-4 lg:col-span-2">
          <LatestUpdate activity={pickup.activity} />
          <ActivityHistory activity={pickup.activity} />
        </div>
      </div>
    </main>
    </div>
  )
}

function Detail({ label, value, detail }) {
  return (
    <div>
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-semibold text-gray-900">{value}</dd>
      {detail && <dd className="text-xs text-gray-500">{detail}</dd>}
    </div>
  )
}

function LatestUpdate({ activity = [] }) {
  const last = [...activity].reverse().map((event) => ({ event, text: describeActivity(event) })).find(({ text }) => text)
  if (!last) return null
  return (
    <div className="flex gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700">
        <circle cx="10" cy="10" r="7.5" /><path d="m6.8 10.3 2.2 2.1 4.2-4.6" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <div>
        <p className="font-semibold">Latest update · {formatTime(last.event.at)} BST</p>
        <p className="mt-0.5">{last.text.title}{last.text.detail && ` — ${last.text.detail}`}</p>
      </div>
    </div>
  )
}

function ActivityHistory({ activity = [] }) {
  const rows = activity.map((event) => ({ event, text: describeActivity(event) })).filter(({ text }) => text)
  return (
    <section className={CARD}>
      <h2 className="text-lg font-semibold text-gray-900">Activity history</h2>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-gray-500">Nothing recorded yet.</p>
      ) : (
        <ol className="mt-4 space-y-4">
          {rows.map(({ event, text }, index) => (
            <li key={event._id || index}>
              <p className="text-xs text-gray-500">{formatDateTime(event.at)} BST</p>
              <p className="text-sm font-semibold text-gray-900">{text.title}</p>
              {text.detail && <p className="text-xs text-gray-600">{text.detail}</p>}
            </li>
          ))}
        </ol>
      )}
    </section>
  )
}

// The shared frame of an action panel: title, body, and Save / Cancel buttons along the bottom.
function ActionPanel({ title, children, error, saveLabel, saveClass = PRIMARY_BUTTON, busy, onSave, onClose }) {
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); onSave() }}
      className="mt-6 rounded-xl border border-gray-200 bg-gray-50 p-5"
    >
      <h3 className="text-base font-semibold text-gray-900">{title}</h3>
      <div className="mt-4 space-y-4">{children}</div>
      {error && <p role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={`${saveClass} disabled:opacity-60`}>{busy ? 'Saving…' : saveLabel}</button>
        <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>Cancel</button>
      </div>
    </form>
  )
}

function useAction(onDone) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function run(work) {
    setBusy(true)
    setError('')
    try {
      const message = await work()
      await onDone(message)
    } catch (actionError) {
      setError(actionError.message)
    } finally {
      setBusy(false)
    }
  }
  return { busy, error, setError, run }
}

// "Update progress": the next step, prefilled, with an optional handover note.
function ProgressForm({ pickup, next, amount, onDone, onClose }) {
  const [note, setNote] = useState('')
  const { busy, error, run } = useAction(onDone)
  const save = () => run(async () => {
    const body = { status: next.status }
    if (note.trim()) body.note = note.trim()
    const { message } = await api(`/api/pickups/${pickup._id}/status`, { method: 'PATCH', body })
    return message || 'Progress saved.'
  })

  return (
    <ActionPanel title="Update Progress" saveLabel="Save Progress" busy={busy} error={error} onSave={save} onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2">
        <ChoiceCard checked label={next.label} hint={next.hint} name="next-status" />
      </div>
      <label className="block text-sm font-medium text-gray-800">
        {next.status === 'delivered' ? 'Handover note' : 'Note'} <span className="font-normal text-gray-500">· optional</span>
        <input type="text" value={note} onChange={(event) => setNote(event.target.value)} maxLength={500}
          placeholder={next.status === 'delivered' ? `Arrived at ${pickup.destination}` : ''} className={INPUT} />
      </label>
      {next.status === 'delivered' && (
        <NoteBox title="Physical delivery only">
          Saving Delivered does not confirm that {amount} were received or accepted. The receiving coordinator records that separately.
        </NoteBox>
      )}
    </ActionPanel>
  )
}

// "Report delay": a reason and a revised arrival time; the window and history stay.
function DelayForm({ pickup, onDone, onClose }) {
  const [reason, setReason] = useState('')
  const [time, setTime] = useState(() => toDhakaInput(new Date(Date.now() + 30 * 60000)))
  const { busy, error, setError, run } = useAction(onDone)
  const now = useNow(60000)
  const save = () => {
    if (!reason.trim()) return setError('Enter a reason for the delay.')
    if (!time || new Date(fromDhakaInput(time)) <= new Date()) return setError('Choose a revised arrival time in the future.')
    return run(async () => {
      const { message } = await api(`/api/pickups/${pickup._id}/delay`, {
        method: 'POST', body: { reason: reason.trim(), revisedArrivalTime: fromDhakaInput(time) },
      })
      return message || 'Delay saved.'
    })
  }

  return (
    <ActionPanel title="Report Delay" saveLabel="Save Delay" busy={busy} error={error} onSave={save} onClose={onClose}>
      <label className="block text-sm font-medium text-gray-800">
        Reason for delay · required
        <input type="text" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} className={INPUT} />
      </label>
      <label className="block text-sm font-medium text-gray-800">
        Revised arrival time · BST · required
        <input type="datetime-local" value={time} min={toDhakaInput(new Date(now))} onChange={(event) => setTime(event.target.value)} className={INPUT} />
      </label>
      {time && (
        <NoteBox tone="amber" title={`Revised ETA: ${formatDateTime(fromDhakaInput(time))} BST`}>
          The pickup window, the destination and the earlier history stay as they are.
        </NoteBox>
      )}
    </ActionPanel>
  )
}

// "Cancel pickup": a reason, a warning, then a confirm step ("Review cancellation").
function CancelForm({ pickup, amount, onDone, onClose }) {
  const [reason, setReason] = useState('')
  const [confirming, setConfirming] = useState(false)
  const { busy, error, setError, run } = useAction(onDone)
  const review = () => {
    if (!reason.trim()) return setError('Enter a reason for cancelling this pickup.')
    setError('')
    return setConfirming(true)
  }
  const confirm = () => run(async () => {
    const { message } = await api(`/api/pickups/${pickup._id}/cancel`, { method: 'POST', body: { reason: reason.trim() } })
    setConfirming(false)
    return message || 'Pickup cancelled.'
  })

  return (
    <ActionPanel title="Cancel Pickup" saveLabel="Review Cancellation" saveClass={DANGER_BUTTON} busy={busy} error={confirming ? '' : error} onSave={review} onClose={onClose}>
      <label className="block text-sm font-medium text-gray-800">
        Cancellation reason · required
        <input type="text" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} className={INPUT} />
      </label>
      <NoteBox tone="red" title="Pickup will not be counted as completed">
        The {amount} are not a successful delivery. The reservation is cancelled with it, and the food goes back to the
        donor&apos;s post only if its pickup window is still open. The assignment and collection history are kept.
      </NoteBox>
      <ConfirmDialog
        open={confirming}
        title="Confirm pickup cancellation"
        confirmLabel="Confirm cancellation"
        cancelLabel="Keep pickup"
        danger
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setConfirming(false)}
      >
        <p><span className="font-medium">{pickupRef(pickup)}</span> · {amount} · {pickup.foodName}</p>
        <p>Reason: {reason.trim()}</p>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </ConfirmDialog>
    </ActionPanel>
  )
}

// "Assign collector": the coordinator's collectors as cards; only active, available ones can be picked.
function AssignForm({ pickup, amount, onDone, onClose }) {
  const [collectors, setCollectors] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [chosen, setChosen] = useState('')
  const [note, setNote] = useState('')
  const { busy, error, setError, run } = useAction(onDone)
  const current = pickup.collector && pickup.collector._id

  useEffect(() => {
    let active = true
    api('/api/collectors/mine').then(
      ({ data }) => { if (active) setCollectors(data) },
      (failed) => { if (active) setLoadError(failed.message) },
    )
    return () => { active = false }
  }, [])

  const save = () => {
    if (!chosen) return setError('Choose an available collector.')
    return run(async () => {
      const body = { collectorId: chosen }
      if (current) body.expectedCollectorId = current
      if (note.trim()) body.note = note.trim()
      await api(`/api/pickups/${pickup._id}/assignment`, { method: 'PATCH', body })
      const name = collectors.find((collector) => collector._id === chosen)?.name
      return `Assignment confirmed: ${name || 'the collector'} will collect ${amount}.`
    })
  }

  const listed = (collectors || []).filter((collector) => collector.isActive)
  return (
    <ActionPanel title={current ? 'Reassign Collector' : 'Assign a Collector'} saveLabel="Confirm Assignment" busy={busy} error={error} onSave={save} onClose={onClose}>
      <p className="text-sm text-gray-600">Select one collector. Only available collectors can be assigned.</p>
      {loadError && <NoteBox tone="red" title="Couldn't load your collectors">{loadError}</NoteBox>}
      {!collectors && !loadError && <p className="text-sm text-gray-500">Loading collectors…</p>}
      {collectors && listed.length === 0 && (
        <NoteBox tone="amber" title="No active collectors">Add a collector from your dashboard first.</NoteBox>
      )}
      {listed.length > 0 && (
        <div role="radiogroup" aria-label="Collectors" className="space-y-2">
          {listed.map((collector) => {
            const isCurrent = collector._id === current
            const eligible = collector.availability === 'available' && !isCurrent
            return (
              <label
                key={collector._id}
                className={`flex items-center gap-3 rounded-lg border px-4 py-3 ${
                  chosen === collector._id ? 'border-emerald-700 bg-emerald-50' : 'border-gray-200 bg-white'
                } ${eligible ? 'cursor-pointer hover:border-emerald-300' : 'cursor-not-allowed opacity-60'}`}
              >
                <input type="radio" name="collector" value={collector._id} checked={chosen === collector._id} disabled={!eligible}
                  onChange={() => setChosen(collector._id)} className="h-4 w-4 accent-emerald-700" />
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-gray-900">{collector.name}{isCurrent && <span className="ml-2 text-xs font-normal text-gray-500">current collector</span>}</span>
                  <span className="block text-xs text-gray-600">
                    {[collector.phone, VEHICLES[collector.vehicleType], collector.serviceArea].filter(Boolean).join(' · ')}
                  </span>
                </span>
                <AvailabilityBadge availability={collector.availability} />
              </label>
            )
          })}
        </div>
      )}
      <label className="block text-sm font-medium text-gray-800">
        Note for the collector <span className="font-normal text-gray-500">· optional</span>
        <textarea value={note} onChange={(event) => setNote(event.target.value)} rows={2} maxLength={500}
          placeholder={`Collect all ${amount}. Deliver directly to ${pickup.destination}.`} className={INPUT} />
      </label>
    </ActionPanel>
  )
}

function ChoiceCard({ checked, label, hint, name }) {
  return (
    <label className={`flex items-center gap-3 rounded-lg border px-4 py-3 ${checked ? 'border-emerald-700 bg-emerald-50' : 'border-gray-200 bg-white'}`}>
      <input type="radio" name={name} checked={checked} readOnly className="h-4 w-4 accent-emerald-700" />
      <span>
        <span className="block text-sm font-semibold text-gray-900">{label}</span>
        <span className="block text-xs text-gray-600">{hint}</span>
      </span>
    </label>
  )
}

function RefreshIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <path d="M16 10a6 6 0 0 1-10.4 4M4 10a6 6 0 0 1 10.4-4M14.5 3v3h-3M5.5 17v-3h3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ClockIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <circle cx="10" cy="10" r="7" /><path d="M10 6.5V10l2.5 1.5" strokeLinecap="round" />
    </svg>
  )
}

function PersonIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-4 w-4">
      <circle cx="10" cy="7" r="3" /><path d="M4 17c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5" strokeLinecap="round" />
    </svg>
  )
}
