import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import ContextCard, { NoteBox } from '../components/ContextCard.jsx'
import DietChips from '../components/DietChips.jsx'
import PageHeading from '../components/PageHeading.jsx'
import RequestReservations from '../components/RequestReservations.jsx'
import ReserveBox from '../components/ReserveBox.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import SuggestedFood from '../components/SuggestedFood.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { REQUEST_STATUS_STYLES, formatQuantity, useFoodUnits } from '../lib/food.js'

const SHORT = { dateStyle: 'medium', timeStyle: 'short' }

// /food/requests/:id: one of my food requests (#26), the food suggested for it (#27),
// and reserving it (#28).
export default function FoodRequestDetailsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const { units } = useFoodUnits()
  const [request, setRequest] = useState(null)
  const [error, setError] = useState('')
  const [cancelling, setCancelling] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [actionError, setActionError] = useState('')
  // Bumped after reserving or cancelling, so the suggestions and reservations reload.
  const [refreshKey, setRefreshKey] = useState(0)
  const refresh = () => setRefreshKey((key) => key + 1)
  const justCreated = Boolean(location.state && location.state.justCreated)

  useEffect(() => {
    let active = true
    api(`/api/food-requests/${id}`).then(
      ({ data }) => active && setRequest(data),
      (loadError) => active && setError(loadError.message),
    )
    return () => { active = false }
  }, [id])

  async function cancelRequest() {
    setBusy(true)
    setActionError('')
    try {
      const { data } = await api(`/api/food-requests/${id}/cancel`, { method: 'POST', body: { reason: reason.trim() } })
      setRequest(data)
      setCancelling(false)
    } catch (cancelError) {
      setActionError(cancelError.message)
    } finally {
      setBusy(false)
    }
  }

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <NoteBox tone="red" title="Couldn't load this request">{error}</NoteBox>
        <Link to="/dashboard/coordinator" className="mt-4 inline-block text-sm text-emerald-700 hover:underline">← My requests</Link>
      </main>
    )
  }
  if (!request) return <main className="mx-auto max-w-6xl px-4 py-10 text-sm text-gray-500">Loading…</main>

  const pending = request.status === 'pending'
  const open = pending || request.status === 'matched'
  const amount = formatQuantity(request.quantity, request.unit, units)
  const reservedPercent = Math.min(100, Math.round((request.reservedQuantity / request.quantity) * 100))
  const afterChange = (data) => {
    // A pickup cancellation returns only the reservation; `refresh()` reloads the request itself.
    if (data?.request) setRequest(data.request)
    refresh()
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <PageHeading
        eyebrow="Surplus food · Food requests"
        title={`${amount} of food`}
        subtitle={`Needed by ${formatDhaka(request.deadline, SHORT)} BST · requested ${formatDhaka(request.createdAt, SHORT)}`}
      />

      {justCreated && (
        <div className="mt-6">
          <NoteBox title="Request submitted">Donors&apos; food that fits this request will be suggested to you.</NoteBox>
        </div>
      )}
      {actionError && !cancelling && <div className="mt-6"><NoteBox tone="red">{actionError}</NoteBox></div>}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
          <h2 className="text-lg font-semibold text-gray-900">Request details</h2>
          <dl className="mt-4 grid gap-5 sm:grid-cols-2">
            <div>
              <dt className="text-xs text-gray-500">Amount</dt>
              <dd className="mt-0.5 font-semibold text-gray-900">{amount}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-gray-500">Reserved so far</dt>
              <dd className="mt-1">
                <div
                  className="h-2 overflow-hidden rounded-full bg-gray-100"
                  role="progressbar"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={reservedPercent}
                  aria-label="Share of the request reserved"
                >
                  <div className="h-full bg-emerald-600" style={{ width: `${reservedPercent}%` }} />
                </div>
                <p className="mt-1 text-sm text-gray-700">
                  {formatQuantity(request.reservedQuantity, request.unit, units)} of {amount} reserved
                  {request.stillNeeded > 0 ? ` · ${formatQuantity(request.stillNeeded, request.unit, units)} still needed` : ' · all reserved'}
                </p>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-gray-500">People to serve</dt>
              <dd className="mt-0.5 font-semibold text-gray-900">{request.peopleToServe || 'Not given'}</dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-gray-500">Dietary needs</dt>
              <dd className="mt-1"><DietChips tags={request.dietaryNeeds} empty="Any food is fine" /></dd>
            </div>
            <div className="sm:col-span-2">
              <dt className="text-xs text-gray-500">Deliver to</dt>
              <dd className="mt-0.5 font-semibold text-gray-900">{request.location.address}</dd>
              <dd className="text-xs text-gray-500">{request.location.lat}, {request.location.lon}</dd>
            </div>
            {request.notes && (
              <div className="sm:col-span-2">
                <dt className="text-xs text-gray-500">Notes</dt>
                <dd className="mt-0.5 whitespace-pre-line text-sm text-gray-800">{request.notes}</dd>
              </div>
            )}
          </dl>
        </section>

        <aside>
          <ContextCard
            title="Request status"
            rows={[
              { label: 'Status', value: <StatusBadge status={request.status} styles={REQUEST_STATUS_STYLES} /> },
              { label: 'Needed by', value: `${formatDhaka(request.deadline, SHORT)} BST` },
              request.status === 'cancelled' && {
                label: 'Cancelled', value: formatDhaka(request.cancelledAt, SHORT), detail: request.cancelReason || undefined,
              },
            ]}
          >
            {pending && <NoteBox tone="amber" title="Still editable">You can edit or cancel this request until food is reserved for it.</NoteBox>}
            {request.status === 'matched' && (
              <NoteBox title="Food reserved">The request is locked while food is held for it. Cancel the reservations to edit it.</NoteBox>
            )}
            {request.status === 'expired' && <NoteBox tone="amber" title="Deadline passed">This request is closed. Make a new one if you still need food.</NoteBox>}
          </ContextCard>
        </aside>
      </div>

      <div className="mt-6">
        <RequestReservations requestId={id} refreshKey={refreshKey} onCancelled={afterChange} />
      </div>

      {open && (
        <div className="mt-6">
          <SuggestedFood
            requestId={id}
            refreshKey={refreshKey}
            renderAction={(match) => (
              <ReserveBox
                key={`${match.listing._id}-${match.listing.remainingQuantity}-${request.stillNeeded}`}
                match={match}
                request={request}
                onReserved={afterChange}
                onStale={refresh}
              />
            )}
          />
        </div>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => navigate('/dashboard/coordinator')}
          className="rounded-md border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-emerald-800 hover:bg-gray-50"
        >
          Back to requests
        </button>
        {pending && (
          <>
            <Link
              to={`/food/requests/${id}/edit`}
              className="rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800"
            >
              Edit request
            </Link>
            <button
              type="button"
              onClick={() => { setActionError(''); setCancelling(true) }}
              className="rounded-md border border-red-200 bg-red-50 px-5 py-2.5 text-sm font-medium text-red-700 hover:bg-red-100"
            >
              Cancel request
            </button>
          </>
        )}
      </div>

      <ConfirmDialog
        open={cancelling}
        title="Cancel this request?"
        confirmLabel="Cancel request"
        danger
        busy={busy}
        onConfirm={cancelRequest}
        onCancel={() => setCancelling(false)}
      >
        <p>Donors&apos; food will no longer be suggested for it. This can&apos;t be undone.</p>
        <label htmlFor="cancel-reason" className="mt-3 block text-sm font-medium text-gray-800">Reason (optional)</label>
        <input
          id="cancel-reason"
          value={reason}
          maxLength={300}
          onChange={(event) => setReason(event.target.value)}
          className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900"
          placeholder="e.g. We got food from a neighbour"
        />
        {actionError && <p role="alert" className="mt-2 text-sm text-red-600">{actionError}</p>}
      </ConfirmDialog>
    </main>
  )
}
