import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../auth/auth-context.js'
import AvailabilitySwitch from '../components/AvailabilitySwitch.jsx'
import { NoteBox } from '../components/ContextCard.jsx'
import { DashboardPage, ListPanel, Notice, PanelEmpty, PanelNote } from '../components/Dashboard.jsx'
import { api } from '../lib/api.js'
import { formatDhaka, fromDhakaInput, toDhakaInput } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }
const REFRESH_MS = 20000
const NEXT_STEP = {
  assigned: { status: 'collected', label: 'Mark as collected' },
  collected: { status: 'in_transit', label: 'Start delivery' },
  in_transit: { status: 'delivered', label: 'Mark delivered' },
}
const ACTIVE_STATUSES = ['assigned', 'collected', 'in_transit']
const STATUS_CLASSES = {
  assigned: 'bg-blue-100 text-blue-800',
  collected: 'bg-amber-100 text-amber-800',
  in_transit: 'bg-violet-100 text-violet-800',
  delivered: 'bg-emerald-100 text-emerald-800',
  cancelled: 'bg-gray-100 text-gray-700',
}

export default function CollectorDashboardPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [pickups, setPickups] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busyId, setBusyId] = useState(null)
  const [actionErrors, setActionErrors] = useState({})
  const [delayFor, setDelayFor] = useState(null)
  const [delayReason, setDelayReason] = useState('')
  const [delayTime, setDelayTime] = useState('')
  const [delayBusy, setDelayBusy] = useState(false)
  const [delayErrors, setDelayErrors] = useState({})
  const loadSeq = useRef(0)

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

  useEffect(() => {
    load()
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') load()
    }, REFRESH_MS)
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
      loadSeq.current += 1
    }
  }, [load])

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

  function openDelay(pickup) {
    setDelayFor(pickup._id)
    setDelayReason('')
    setDelayTime(toDhakaInput(new Date(Date.now() + 30 * 60 * 1000)))
    setDelayErrors((current) => ({ ...current, [pickup._id]: undefined }))
  }

  async function reportDelay(pickup) {
    const reason = delayReason.trim()
    if (!reason) {
      setDelayErrors((current) => ({ ...current, [pickup._id]: 'Enter a reason for the delay.' }))
      return
    }
    if (!delayTime || new Date(fromDhakaInput(delayTime)) <= new Date()) {
      setDelayErrors((current) => ({ ...current, [pickup._id]: 'Choose a revised arrival time in the future.' }))
      return
    }

    setDelayBusy(true)
    setNotice('')
    setDelayErrors((current) => ({ ...current, [pickup._id]: undefined }))
    try {
      const { message } = await api(`/api/pickups/${pickup._id}/delay`, {
        method: 'POST',
        body: { reason, revisedArrivalTime: fromDhakaInput(delayTime) },
      })
      setNotice(message || 'Delay reported.')
      setDelayFor(null)
      await load()
    } catch (actionError) {
      setDelayErrors((current) => ({ ...current, [pickup._id]: actionError.message }))
    } finally {
      setDelayBusy(false)
    }
  }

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
          </PanelEmpty>
        )}
        {pickups && pickups.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {pickups.map((pickup) => {
              const next = NEXT_STEP[pickup.status]
              const active = ACTIVE_STATUSES.includes(pickup.status)
              return (
                <li key={pickup._id} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-gray-900">{pickup.foodName}</h3>
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${STATUS_CLASSES[pickup.status] || 'bg-gray-100 text-gray-700'}`}>
                          {pickup.status.replaceAll('_', ' ')}
                        </span>
                        {pickup.late && (
                          <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-700">Late</span>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-gray-700">{formatQuantity(pickup.quantity, pickup.unit, units)}</p>
                      <p className="mt-1 text-sm text-gray-700">
                        <span className="font-medium">Pickup from:</span> {pickup.pickupLocation}
                      </p>
                      <p className="text-sm text-gray-700">
                        <span className="font-medium">Deliver to:</span> {pickup.destination}
                      </p>
                      <p className="mt-1 text-sm text-gray-600">
                        Scheduled {formatDhaka(pickup.scheduledPickupTime, TIME)}
                        {pickup.pickupWindowStart && pickup.pickupWindowEnd && (
                          <> · Pickup window {formatDhaka(pickup.pickupWindowStart, TIME)} – {formatDhaka(pickup.pickupWindowEnd, TIME)}</>
                        )}
                      </p>
                      {pickup.revisedArrivalTime && active && (
                        <p className="mt-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                          <span className="font-semibold">Delayed</span>
                          {' · '}Revised ETA {formatDhaka(pickup.revisedArrivalTime, TIME)}
                        </p>
                      )}
                      {pickup.status === 'cancelled' && pickup.cancellationReason && (
                        <p className="mt-2 text-xs text-gray-600">Cancelled: {pickup.cancellationReason}</p>
                      )}
                      {actionErrors[pickup._id] && (
                        <p role="alert" className="mt-2 text-sm text-red-700">{actionErrors[pickup._id]}</p>
                      )}
                    </div>
                    <div className="flex flex-col items-stretch gap-2">
                      {next && (
                        <button
                          type="button"
                          onClick={() => advancePickup(pickup)}
                          disabled={Boolean(busyId)}
                          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {busyId === pickup._id ? 'Updating…' : next.label}
                        </button>
                      )}
                      {active && (
                        <button
                          type="button"
                          onClick={() => openDelay(pickup)}
                          disabled={Boolean(busyId) || delayBusy}
                          className="rounded-md border border-amber-300 bg-white px-4 py-2 text-sm font-medium text-amber-800 hover:bg-amber-50 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          Report delay
                        </button>
                      )}
                    </div>
                  </div>

                  {delayFor === pickup._id && (
                    <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-4">
                      <p className="text-sm font-semibold text-amber-950">Report a delay</p>
                      <p className="mt-0.5 text-xs text-amber-800">
                        The pickup window stays the same. Your coordinator and the donor will see the revised ETA.
                      </p>
                      <div className="mt-3 grid gap-3 sm:grid-cols-2">
                        <label className="block text-xs font-medium text-gray-700">
                          Reason for delay · required
                          <input
                            type="text"
                            value={delayReason}
                            onChange={(event) => setDelayReason(event.target.value)}
                            placeholder="Heavy traffic on Asad Avenue"
                            maxLength={300}
                            className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                          />
                        </label>
                        <label className="block text-xs font-medium text-gray-700">
                          Revised arrival time · Dhaka time
                          <input
                            type="datetime-local"
                            value={delayTime}
                            min={toDhakaInput(new Date())}
                            onChange={(event) => setDelayTime(event.target.value)}
                            className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                          />
                        </label>
                      </div>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => reportDelay(pickup)}
                          disabled={delayBusy}
                          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                        >
                          {delayBusy ? 'Saving…' : 'Save delay'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setDelayFor(null)}
                          disabled={delayBusy}
                          className="rounded-md border border-gray-300 bg-white px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-50"
                        >
                          Cancel
                        </button>
                      </div>
                      {delayErrors[pickup._id] && (
                        <p role="alert" className="mt-2 text-sm text-red-700">{delayErrors[pickup._id]}</p>
                      )}
                    </div>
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
