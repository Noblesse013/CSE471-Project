import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import { NoteBox } from './ContextCard.jsx'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }

// #28 The food reserved for one request, with a Cancel button that gives the food back to the donor.
// onCancelled(data) gets { reservation, listing, request } from the API. `refreshKey` reloads the list.
export default function RequestReservations({ requestId, refreshKey = 0, onCancelled }) {
  const { units } = useFoodUnits()
  const [reservations, setReservations] = useState(null)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState(null)
  const [busy, setBusy] = useState(false)
  const [cancelError, setCancelError] = useState('')

  useEffect(() => {
    let active = true
    api(`/api/reservations/mine?requestId=${requestId}`).then(
      ({ data }) => active && setReservations(data),
      (loadError) => active && setError(loadError.message),
    )
    return () => { active = false }
  }, [requestId, refreshKey])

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

  if (error) return <NoteBox tone="red" title="Couldn't load your reservations">{error}</NoteBox>
  if (!reservations || reservations.length === 0) return null

  return (
    <section className="rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-5 py-4">
        <h2 className="text-lg font-semibold text-gray-900">Reserved for this request</h2>
        <p className="mt-0.5 text-sm text-gray-600">This food is held for you. Cancel it if you can&apos;t collect it, so others can.</p>
      </div>
      <ul className="divide-y divide-gray-100">
        {reservations.map((reservation) => {
          const post = reservation.listing
          const active = reservation.status === 'active'
          return (
            <li key={reservation._id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4 text-sm">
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
              </div>
              {active ? (
                <button
                  type="button"
                  onClick={() => { setCancelError(''); setCancelling(reservation) }}
                  className="rounded-md border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
                >
                  Cancel reservation
                </button>
              ) : (
                <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium capitalize text-gray-700">{reservation.status}</span>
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
    </section>
  )
}
