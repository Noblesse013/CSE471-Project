import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import AvailabilitySwitch from '../components/AvailabilitySwitch.jsx'
import { NoteBox } from '../components/ContextCard.jsx'
import { DashboardPage, ListPanel, Notice, PanelEmpty, PanelNote } from '../components/Dashboard.jsx'
import PickupJourney from '../components/PickupJourney.jsx'
import PickupStatusBadge from '../components/PickupStatusBadge.jsx'
import { api } from '../lib/api.js'
import { useAutoRefresh } from '../lib/useAutoRefresh.js'
import { mapsLink, nextPickup, windowCountdown } from '../lib/dashboards.js'
import { formatDhaka, fromDhakaInput, toDhakaInput } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { getTelegramStatus } from '../lib/telegram.js'
import { useNow } from '../lib/useNow.js'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }
const REFRESH_MS = 20000
const NEXT_STEP = {
  assigned: { status: 'collected', label: 'Mark as collected' },
  collected: { status: 'in_transit', label: 'Start delivery' },
  in_transit: { status: 'delivered', label: 'Mark delivered' },
}
const ACTIVE_STATUSES = ['assigned', 'collected', 'in_transit']
// The same problem types the API accepts. A report never changes the pickup status.
const PROBLEM_TYPES = [
  { value: 'donor_unavailable', label: 'Donor not available' },
  { value: 'less_food', label: 'Less food than expected' },
  { value: 'unsafe_food', label: 'Food looks unsafe' },
  { value: 'vehicle_issue', label: 'Vehicle issue or accident' },
  { value: 'wrong_address', label: 'Wrong address or destination closed' },
  { value: 'other', label: 'Other problem' },
]

export default function CollectorDashboardPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [pickups, setPickups] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [actionErrors, setActionErrors] = useState({})
  // Which pickup's "Report delay" / "Report a problem" form is open, and whether it is saving.
  const [delayFor, setDelayFor] = useState(null)
  const [delayBusy, setDelayBusy] = useState(false)
  const [problemFor, setProblemFor] = useState(null)
  const [problemBusy, setProblemBusy] = useState(false)
  const loadSeq = useRef(0)
  const now = useNow(30000)
  const [telegram, setTelegram] = useState(null)

  useEffect(() => {
    let live = true
    getTelegramStatus().then((status) => { if (live) setTelegram(status) }, () => {})
    return () => { live = false }
  }, [])

  const load = useCallback(() => {
    const mine = ++loadSeq.current
    return api('/api/pickups/assigned').then(
      ({ data }) => {
        if (mine === loadSeq.current) {
          setPickups(data)
          setError('')
        }
      },
      (loadError) => { if (mine === loadSeq.current) setError(loadError.message) },
    )
  }, [])

  useAutoRefresh(load, REFRESH_MS)
  // After leaving the page, a load that is still on its way changes nothing.
  useEffect(() => () => { loadSeq.current += 1 }, [])

  async function advancePickup(pickup) {
    const next = NEXT_STEP[pickup.status]
    if (!next) return
    setBusyId(pickup._id)
    setNotice('')
    setActionErrors((current) => ({ ...current, [pickup._id]: undefined }))
    try {
      const { message } = await api(`/api/pickups/${pickup._id}/status`, {
        method: 'PATCH',
        body: { status: next.status },
      })
      setNotice(message || 'Pickup status updated.')
      await load()
    } catch (actionError) {
      setActionErrors((current) => ({ ...current, [pickup._id]: actionError.message }))
    } finally {
      setBusyId(null)
    }
  }

  // A form saved: show its message, close it and reload the pickups.
  const formDone = (closeForm) => async (message) => {
    setNotice(message)
    closeForm(null)
    await load()
  }

  const upNextPickup = nextPickup(pickups)

  return (
    <DashboardPage
      eyebrow="Collector dashboard"
      title={`Hello, ${user.name || 'collector'}`}
      subtitle="Your pickups scheduled for today. All times are Dhaka time (BST)."
      actions={<AvailabilitySwitch />}
    >
      <Notice>{notice}</Notice>
      {error && <div className="mt-6"><NoteBox tone="red" title="Couldn't load your pickups">{error}</NoteBox></div>}

      <ListPanel title="Today's pickups" shown={pickups ? pickups.length : null}>
        {!pickups && !error && <PanelNote>Loading today&apos;s pickups…</PanelNote>}
        {pickups && pickups.length === 0 && (
          <PanelEmpty title="No pickups scheduled for today">
            Pickups assigned to you for today will appear here.
            {telegram && (telegram.linked ? (
              <span className="mt-3 block text-emerald-800">Your Telegram is linked, so new pickups also reach your phone.</span>
            ) : (
              <span className="mt-3 block">
                <Link to="/settings/telegram" className="font-medium text-emerald-700 underline">Link Telegram</Link> to get new pickups on your phone.
              </span>
            ))}
          </PanelEmpty>
        )}
        {pickups && pickups.length > 0 && (
          <ul className="space-y-4 p-4">
            {pickups.map((pickup) => {
              const next = NEXT_STEP[pickup.status]
              const active = ACTIVE_STATUSES.includes(pickup.status)
              const upNext = upNextPickup && upNextPickup._id === pickup._id
              const countdown = active ? windowCountdown(pickup, now) : ''
              const coordinator = pickup.coordinator && typeof pickup.coordinator === 'object' ? pickup.coordinator : null
              return (
                <li
                  key={pickup._id}
                  className={`rounded-xl border p-4 ${upNext ? 'border-emerald-300 bg-emerald-50/40 ring-1 ring-emerald-200' : 'border-gray-200'} ${active ? '' : 'opacity-80'}`}
                >
                  {(upNext || countdown) && (
                    <p className="mb-2 flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wide">
                      {upNext && <span className="text-emerald-800">Next up</span>}
                      {countdown && (
                        <span className={countdown === 'Window ended' ? 'text-red-700' : 'text-gray-600'}>{countdown}</span>
                      )}
                    </p>
                  )}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-gray-900">{pickup.foodName}</h3>
                        <PickupStatusBadge status={pickup.status} />
                        {pickup.late && <PickupStatusBadge status="late" />}
                      </div>
                      <p className="mt-1 text-sm text-gray-700">{formatQuantity(pickup.quantity, pickup.unit, units)}</p>
                      <PlaceLine label="Pickup from" address={pickup.pickupLocation} />
                      <PlaceLine label="Deliver to" address={pickup.destination} />
                      {pickup.instructions && (
                        <div className="mt-2 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-950">
                          <p className="text-xs font-semibold uppercase tracking-wide text-sky-800">
                            Note from {(coordinator && coordinator.name) || 'your coordinator'}
                          </p>
                          <p className="mt-0.5 whitespace-pre-line">{pickup.instructions}</p>
                        </div>
                      )}
                      <p className="mt-1 text-sm text-gray-600">
                        Scheduled {formatDhaka(pickup.scheduledPickupTime, TIME)}
                        {pickup.pickupWindowStart && pickup.pickupWindowEnd && (
                          <> · Pickup window {formatDhaka(pickup.pickupWindowStart, TIME)} – {formatDhaka(pickup.pickupWindowEnd, TIME)}</>
                        )}
                      </p>
                      <div className="max-w-xl"><PickupJourney pickup={pickup} compact /></div>
                      {pickup.revisedArrivalTime && active && (
                        <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                          <span className="font-semibold">Delayed</span>
                          {' · '}Revised ETA {formatDhaka(pickup.revisedArrivalTime, TIME)}
                        </p>
                      )}
                      {pickup.status === 'cancelled' && pickup.cancellationReason && (
                        <p className="mt-2 text-xs text-gray-600">Cancelled: {pickup.cancellationReason}</p>
                      )}
                      {coordinator && coordinator.email && active && (
                        <p className="mt-2 text-sm">
                          <a href={`mailto:${coordinator.email}`} className="font-medium text-emerald-700 hover:underline">
                            Email {coordinator.name || 'your coordinator'}
                          </a>
                        </p>
                      )}
                      {actionErrors[pickup._id] && (
                        <p role="alert" className="mt-2 text-sm text-red-700">{actionErrors[pickup._id]}</p>
                      )}
                    </div>
                    <div className="flex w-full flex-col items-stretch gap-2 sm:w-auto">
                      {next && (
                        <button
                          type="button"
                          onClick={() => advancePickup(pickup)}
                          disabled={Boolean(busyId)}
                          className="rounded-md bg-emerald-700 px-4 py-3 text-base font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50 sm:py-2 sm:text-sm"
                        >
                          {busyId === pickup._id ? 'Updating…' : next.label}
                        </button>
                      )}
                      {active && (
                        <button
                          type="button"
                          onClick={() => setDelayFor(pickup._id)}
                          disabled={Boolean(busyId) || delayBusy}
                          className="rounded-md border border-amber-300 bg-white px-4 py-2.5 text-sm sm:py-2 font-medium text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Report delay
                        </button>
                      )}
                      {active && (
                        <button
                          type="button"
                          onClick={() => setProblemFor(pickup._id)}
                          disabled={Boolean(busyId) || delayBusy || problemBusy}
                          className="rounded-md border border-red-300 bg-white px-4 py-2.5 text-sm sm:py-2 font-medium text-red-700 hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Report a problem
                        </button>
                      )}
                    </div>
                  </div>

                  {delayFor === pickup._id && (
                    <DelayForm
                      pickup={pickup} busy={delayBusy} setBusy={setDelayBusy} onStart={() => setNotice('')}
                      onDone={formDone(setDelayFor)} onClose={() => setDelayFor(null)}
                    />
                  )}
                  {problemFor === pickup._id && (
                    <ProblemForm
                      pickup={pickup} busy={problemBusy} setBusy={setProblemBusy} onStart={() => setNotice('')}
                      onDone={formDone(setProblemFor)} onClose={() => setProblemFor(null)}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </ListPanel>
    </DashboardPage>
  )
}

// Sends one report for a pickup. Returns the server's message, or throws its error.
async function sendReport(pickup, path, body, fallback) {
  const { message } = await api(`/api/pickups/${pickup._id}/${path}`, { method: 'POST', body })
  return message || fallback
}

const FORM_INPUT = 'mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm'
const FORM_LABEL = 'block text-xs font-medium text-gray-700'
const CANCEL_BUTTON = 'rounded-md border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-50'

// "Report a delay": a reason and a new arrival time. The pickup window stays the same.
function DelayForm({ pickup, busy, setBusy, onStart, onDone, onClose }) {
  const [reason, setReason] = useState('')
  const [time, setTime] = useState(() => toDhakaInput(new Date(Date.now() + 30 * 60 * 1000)))
  const [earliest] = useState(() => toDhakaInput(new Date()))
  const [error, setError] = useState('')

  async function save() {
    if (!reason.trim()) return setError('Enter a reason for the delay.')
    if (!time || new Date(fromDhakaInput(time)) <= new Date()) return setError('Choose a revised arrival time in the future.')
    setBusy(true)
    onStart()
    setError('')
    try {
      const body = { reason: reason.trim(), revisedArrivalTime: fromDhakaInput(time) }
      await onDone(await sendReport(pickup, 'delay', body, 'Delay reported.'))
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
      <p className="text-sm font-semibold text-amber-950">Report a delay</p>
      <p className="mt-0.5 text-xs text-amber-800">
        The pickup window stays the same. Your coordinator and the donor will see the revised ETA.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className={FORM_LABEL}>
          Reason for delay · required
          <input type="text" value={reason} onChange={(event) => setReason(event.target.value)} maxLength={300} className={FORM_INPUT} />
        </label>
        <label className={FORM_LABEL}>
          Revised arrival time · Dhaka time
          <input
            type="datetime-local" value={time} min={earliest}
            onChange={(event) => setTime(event.target.value)} className={FORM_INPUT}
          />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button" onClick={save} disabled={busy}
          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Save delay'}
        </button>
        <button type="button" onClick={onClose} disabled={busy} className={CANCEL_BUTTON}>Cancel</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  )
}

// "Report a problem": what is wrong and what happened. The pickup status stays the same.
function ProblemForm({ pickup, busy, setBusy, onStart, onDone, onClose }) {
  const [type, setType] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')

  async function save() {
    if (!type) return setError('Choose what is wrong.')
    if (!note.trim()) return setError('Describe the problem so your coordinator can act on it.')
    setBusy(true)
    onStart()
    setError('')
    try {
      await onDone(await sendReport(pickup, 'problem', { type, note: note.trim() }, 'Problem reported.'))
    } catch (saveError) {
      setError(saveError.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-red-200 bg-red-50 p-4">
      <p className="text-sm font-semibold text-red-950">Report a problem</p>
      <p className="mt-0.5 text-xs text-red-800">
        The pickup status stays the same. Your coordinator is told right away and decides what to do.
      </p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className={FORM_LABEL}>
          What is wrong? · required
          <select value={type} onChange={(event) => setType(event.target.value)} className={FORM_INPUT}>
            <option value="">Choose a problem…</option>
            {PROBLEM_TYPES.map((problem) => (
              <option key={problem.value} value={problem.value}>{problem.label}</option>
            ))}
          </select>
        </label>
        <label className={`${FORM_LABEL} sm:col-span-2`}>
          What happened? · required
          <textarea value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} rows={3} className={FORM_INPUT} />
        </label>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button" onClick={save} disabled={busy}
          className="rounded-md bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
        >
          {busy ? 'Saving…' : 'Send report'}
        </button>
        <button type="button" onClick={onClose} disabled={busy} className={CANCEL_BUTTON}>Cancel</button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
    </div>
  )
}

// "Pickup from: Road 7, Mirpur 2 · Open in Maps"
function PlaceLine({ label, address }) {
  const link = mapsLink(address)
  return (
    <p className="mt-1 text-sm text-gray-700">
      <span className="font-medium">{label}:</span> {address}
      {link && (
        <>
          {' · '}
          <a href={link} target="_blank" rel="noreferrer" className="whitespace-nowrap font-medium text-emerald-700 hover:underline">
            Open in Maps<span className="sr-only"> (opens in a new tab)</span>
          </a>
        </>
      )}
    </p>
  )
}
