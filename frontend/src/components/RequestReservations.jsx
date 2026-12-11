import { useCallback, useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import { NoteBox } from './ContextCard.jsx'
import { Link } from 'react-router-dom'
import PickupStatusBadge from './PickupStatusBadge.jsx'
import PickupTimeline from './PickupTimeline.jsx'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }
const REFRESH_MS = 20000

// #28 The food reserved for one request, with a Cancel button that gives the food back to the donor.
// onCancelled(data) gets { reservation, listing, request } from the API. `refreshKey` reloads the list.
export default function RequestReservations({ requestId, refreshKey = 0, onCancelled }) {
  const { units } = useFoodUnits()
  const [reservations, setReservations] = useState(null)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState(null)
  const [busy, setBusy] = useState(false)
  const [cancelError, setCancelError] = useState('')
  const [collectors, setCollectors] = useState(null)
  const [collectorError, setCollectorError] = useState('')
  const [assigningId, setAssigningId] = useState(null)
  const [selectedCollectors, setSelectedCollectors] = useState({})
  // The note for the collector, typed when a new pickup is arranged (sent as `instructions`).
  const [pickupNotes, setPickupNotes] = useState({})
  const [pickupBusyId, setPickupBusyId] = useState(null)
  const [pickupErrors, setPickupErrors] = useState({})
  const [notice, setNotice] = useState('')
  const [cancellingPickup, setCancellingPickup] = useState(null)
  const [pickupCancelReason, setPickupCancelReason] = useState('')
  const [pickupCancelBusy, setPickupCancelBusy] = useState(false)
  const [pickupCancelError, setPickupCancelError] = useState('')

  const load = useCallback(() => api(`/api/reservations/mine?requestId=${requestId}`).then(
    ({ data }) => { setReservations(data); setError('') },
    (loadError) => setError(loadError.message),
  ), [requestId])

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
    }
  }, [load, refreshKey])

  useEffect(() => {
    let active = true
    api('/api/collectors/mine').then(
      ({ data }) => { if (active) { setCollectors(data); setCollectorError('') } },
      (loadError) => { if (active) setCollectorError(loadError.message) },
    )
    return () => { active = false }
  }, [])

  async function cancel() {
    setBusy(true)
    setCancelError('')
    try {
      const { data } = await api(`/api/reservations/${cancelling._id}/cancel`, { method: 'POST', body: {} })
      setReservations((current) => current.map((r) => (r._id === cancelling._id ? { ...r, ...data.reservation, listing: r.listing } : r)))
      setCancelling(null)
      onCancelled(data)
    } catch (failed) {
      setCancelError(failed.message)
    } finally {
      setBusy(false)
    }
  }

  function askCancelPickup(pickup) {
    setPickupCancelReason('')
    setPickupCancelError('')
    setCancellingPickup(pickup)
  }

  async function cancelPickup() {
    const reason = pickupCancelReason.trim()
    if (!reason) {
      setPickupCancelError('Enter a reason for cancelling this pickup.')
      return
    }

    setPickupCancelBusy(true)
    setPickupCancelError('')
    try {
      const { message, data } = await api(`/api/pickups/${cancellingPickup._id}/cancel`, {
        method: 'POST',
        body: { reason },
      })
      setCancellingPickup(null)
      setNotice(message || 'Pickup cancelled.')
      await load()
      // The pickup cancellation also cancels the reservation; refresh the request and its counts.
      if (onCancelled) onCancelled({ reservation: data.reservation })
    } catch (actionError) {
      setPickupCancelError(actionError.message)
    } finally {
      setPickupCancelBusy(false)
    }
  }

  async function arrangePickup(reservation) {
    const collectorId = selectedCollectors[reservation._id]
    if (!collectorId) {
      setPickupErrors((current) => ({ ...current, [reservation._id]: 'Choose an available collector.' }))
      return
    }

    setPickupBusyId(reservation._id)
    setPickupErrors((current) => ({ ...current, [reservation._id]: undefined }))
    try {
      let pickup = reservation.pickup
      if (!pickup || !pickup.active) {
        const note = (pickupNotes[reservation._id] || '').trim()
        const created = await api(`/api/reservations/${reservation._id}/pickup`, { method: 'POST', body: note ? { instructions: note } : {} })
        pickup = created.data.pickup
      }

      const body = { collectorId }
      if (pickup.status === 'assigned' && pickup.collector) body.expectedCollectorId = pickup.collector._id
      await api(`/api/pickups/${pickup._id}/assignment`, { method: 'PATCH', body })
      setAssigningId(null)
      await load()
    } catch (actionError) {
      setPickupErrors((current) => ({ ...current, [reservation._id]: actionError.message }))
      await load()
    } finally {
      setPickupBusyId(null)
    }
  }

  if (error) return <NoteBox tone="red" title="Couldn't load your reservations">{error}</NoteBox>
  if (!reservations || reservations.length === 0) return null
  const eligibleCollectors = (collectors || []).filter((collector) => collector.isActive && collector.availability === 'available')

  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-5 py-4">
        <h2 className="text-lg font-semibold text-gray-900">Reserved for this request</h2>
        <p className="mt-0.5 text-sm text-gray-600">This food is held for you. Cancel it if you can&apos;t collect it, so others can.</p>
      </div>
      {notice && (
        <p role="status" className="mx-5 mt-4 rounded-md bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{notice}</p>
      )}
      <ul className="divide-y divide-gray-100">
        {reservations.map((reservation) => {
          const post = reservation.listing
          const active = reservation.status === 'active'
          const pickup = reservation.pickup
          const canArrange = active && (!pickup || pickup.status === 'cancelled')
          const canAssign = active && pickup && pickup.active && ['pending', 'assigned'].includes(pickup.status)
          const canCancelReservation = active && (!pickup || pickup.status === 'cancelled')
          const canCancelPickup = active && pickup && pickup.active && !['delivered', 'cancelled'].includes(pickup.status)
          return (
            <li key={reservation._id} className="px-5 py-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-semibold text-gray-900">
                    {formatQuantity(reservation.quantity, reservation.unit, units)} of {post ? post.title : 'a food post'}
                  </p>
                  {post && (
                    <p className="text-gray-600">
                      Pickup from {post.pickupLocation.address} · {formatDhaka(post.pickupStart, TIME)} – {formatDhaka(post.pickupEnd, TIME)} BST
                    </p>
                  )}
                  {reservation.donor && (
                    <p className="text-gray-600">
                      Donor: <span className="font-medium text-gray-800">{reservation.donor.name}</span>
                      {' · '}
                      <a
                        href={`mailto:${reservation.donor.email}?subject=${encodeURIComponent(`Pickup: ${post ? post.title : 'your food post'}`)}`}
                        className="text-emerald-700 hover:underline"
                      >
                        {reservation.donor.email}
                      </a>
                    </p>
                  )}
                  <p className="text-xs text-gray-500">
                    Reserved {formatDhaka(reservation.createdAt, TIME)}
                    {!active && ` · ${reservation.status}${reservation.cancelledAt ? ` ${formatDhaka(reservation.cancelledAt, TIME)}` : ''}`}
                  </p>
                  {pickup && (
                    <>
                      <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-gray-700">
                        <span className="inline-flex flex-wrap items-center gap-2">
                          Pickup: <PickupStatusBadge status={pickup.status} />
                          {pickup.collector && <span>· Collector <span className="font-medium">{pickup.collector.name}</span></span>}
                        </span>
                        {pickup.late && (
                          <span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-700">Late</span>
                        )}
                        {pickup.revisedArrivalTime && pickup.active && (
                          <span className="rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">
                            Delayed · revised ETA {formatDhaka(pickup.revisedArrivalTime, TIME)}
                          </span>
                        )}
                      </p>
                      {pickup.status === 'cancelled' && pickup.cancellationReason && (
                        <p className="mt-1 text-xs text-gray-600">Cancellation reason: {pickup.cancellationReason}</p>
                      )}
                      <PickupTimeline activity={pickup.activity} />
                      <Link to={`/pickups/${pickup._id}`} className="mt-2 inline-block text-sm font-medium text-emerald-700 hover:underline">
                        Track pickup →
                      </Link>
                    </>
                  )}
                </div>
                {canCancelReservation ? (
                  <button
                    type="button"
                    onClick={() => { setCancelError(''); setCancelling(reservation) }}
                    className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
                  >
                    Cancel reservation
                  </button>
                ) : canCancelPickup ? (
                  <button
                    type="button"
                    onClick={() => askCancelPickup(pickup)}
                    className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
                  >
                    Cancel pickup
                  </button>
                ) : !active ? (
                  <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium capitalize text-gray-700">{reservation.status}</span>
                ) : pickup && pickup.active ? (
                  <span className="text-xs text-gray-500">Cancel the pickup before cancelling this reservation.</span>
                ) : null}
              </div>
              {(canArrange || canAssign) && (
                <div className="mt-3">
                  {assigningId !== reservation._id ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAssigningId(reservation._id)
                        setPickupErrors((current) => ({ ...current, [reservation._id]: undefined }))
                      }}
                      className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800"
                    >
                      {canArrange ? 'Arrange pickup' : pickup.status === 'assigned' ? 'Reassign collector' : 'Assign collector'}
                    </button>
                  ) : (
                    <div className="flex flex-wrap items-end gap-2">
                      <label className="block min-w-56 text-xs font-medium text-gray-700">
                        Available collector
                        <select
                          value={selectedCollectors[reservation._id] || ''}
                          onChange={(event) => setSelectedCollectors((current) => ({ ...current, [reservation._id]: event.target.value }))}
                          disabled={!collectors || eligibleCollectors.length === 0}
                          className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                        >
                          <option value="">Choose a collector</option>
                          {eligibleCollectors.map((collector) => (
                            <option key={collector._id} value={collector._id}>{collector.name}</option>
                          ))}
                        </select>
                      </label>
                      {canArrange && (
                        <label className="block w-full text-xs font-medium text-gray-700">
                          Note for the collector · optional
                          <textarea
                            value={pickupNotes[reservation._id] || ''}
                            onChange={(event) => setPickupNotes((current) => ({ ...current, [reservation._id]: event.target.value }))}
                            maxLength={1000}
                            rows={2}
                            placeholder="Where exactly to go and who to ask for, e.g. back gate, ask for the kitchen manager."
                            className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                          />
                          <span className="mt-0.5 block font-normal text-gray-500">The collector sees this on their pickup card. You know the donor from this reservation; the collector doesn&apos;t.</span>
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => arrangePickup(reservation)}
                        disabled={pickupBusyId === reservation._id || !collectors || eligibleCollectors.length === 0}
                        className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {pickupBusyId === reservation._id ? 'Saving…' : canArrange ? 'Arrange pickup' : 'Save assignment'}
                      </button>
                      <button type="button" onClick={() => setAssigningId(null)} className="px-3 py-2 text-sm text-gray-600 hover:underline">
                        Cancel
                      </button>
                      {collectorError && <p role="alert" className="w-full text-xs text-red-700">{collectorError}</p>}
                      {!collectorError && collectors && eligibleCollectors.length === 0 && (
                        <p className="w-full text-xs text-gray-600">Add or activate an available collector before arranging this pickup.</p>
                      )}
                    </div>
                  )}
                  {pickupErrors[reservation._id] && <p role="alert" className="mt-2 text-sm text-red-700">{pickupErrors[reservation._id]}</p>}
                </div>
              )}
            </li>
          )
        })}
      </ul>

      <ConfirmDialog
        open={Boolean(cancelling)}
        title="Cancel this reservation?"
        confirmLabel="Cancel reservation"
        danger
        busy={busy}
        onConfirm={cancel}
        onCancel={() => setCancelling(null)}
      >
        {cancelling && (
          <p>
            {formatQuantity(cancelling.quantity, cancelling.unit, units)} goes back to the donor&apos;s post, and other
            coordinators can reserve it.
          </p>
        )}
        {cancelError && <p role="alert" className="text-sm text-red-600">{cancelError}</p>}
      </ConfirmDialog>

      <ConfirmDialog
        open={Boolean(cancellingPickup)}
        title="Cancel this pickup?"
        confirmLabel="Cancel pickup"
        danger
        busy={pickupCancelBusy}
        onConfirm={cancelPickup}
        onCancel={() => setCancellingPickup(null)}
      >
        {cancellingPickup && (
          <>
            <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-red-800">
              <p className="font-medium">This cancels the pickup and its reservation.</p>
              <p className="mt-1 text-xs">
                The food goes back to the donor&apos;s post only if its pickup window is still open.
              </p>
            </div>
            <label className="block text-xs font-medium text-gray-700">
              Reason for cancellation · required
              <textarea
                value={pickupCancelReason}
                onChange={(event) => setPickupCancelReason(event.target.value)}
                rows={3}
                maxLength={300}
                placeholder="Vehicle breakdown"
                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm"
              />
            </label>
            {pickupCancelError && <p role="alert" className="text-sm text-red-600">{pickupCancelError}</p>}
          </>
        )}
      </ConfirmDialog>
    </section>
  )
}
