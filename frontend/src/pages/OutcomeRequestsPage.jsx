import { useEffect, useState } from 'react'
import { useAuth } from '../auth/auth-context.js'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelError, PanelNote, PRIMARY_BUTTON, SECONDARY_BUTTON,
} from '../components/Dashboard.jsx'
import { INPUT } from '../components/ActionPanel.jsx'
import { api } from '../lib/api.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { requestRows } from '../lib/foodOutcome.js'
import { formatDateTime } from '../lib/pickups.js'
import { useAction } from '../lib/useAction.js'

const STATUS_OPTIONS = [
  { value: 'pending', label: 'Waiting for review' },
  { value: 'approved', label: 'Approved' },
  { value: 'rejected', label: 'Rejected' },
  { value: 'all', label: 'All requests' },
]

// The note that goes with an approve or reject. It is required, and it tells the requester (and
// the donor) why the admin decided that way.
function DecisionForm({ request, decision, onDone, onClose }) {
  const [note, setNote] = useState('')
  const { busy, error, setError, run } = useAction(onDone)
  const approving = decision === 'approved'

  const submit = () => {
    const text = note.trim()
    if (!text) return setError('Say why you made this decision.')
    if (text.length > 1000) return setError('Keep the note to 1000 characters.')
    return run(async () => {
      const { message } = await api(`/api/outcome-requests/${request._id}/decision`, {
        method: 'POST',
        body: { decision, note: text },
      })
      return message || (approving ? 'Request approved.' : 'Request rejected.')
    })
  }

  return (
    <form onSubmit={(event) => { event.preventDefault(); submit() }} className="mt-3 rounded-lg border border-gray-200 bg-gray-50 p-4">
      <p className="text-sm text-gray-600">
        {approving
          ? 'Approving applies the change to the food record and tells the requester and the donor.'
          : 'Rejecting changes no food. The requester and the donor are told why.'}
      </p>
      <label className="mt-3 block text-sm font-medium text-gray-800">
        Note · required
        <textarea
          value={note} onChange={(event) => { setError(''); setNote(event.target.value) }} maxLength={1000} rows={3}
          placeholder={approving ? 'e.g. Checked the delivery note and approved.' : 'e.g. The original count was right.'}
          className={INPUT}
        />
      </label>
      {error && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
      <div className="mt-3 flex flex-wrap gap-3">
        <button type="submit" disabled={busy} className={`${approving ? PRIMARY_BUTTON : SECONDARY_BUTTON} disabled:opacity-60`}>
          {busy ? 'Saving…' : approving ? 'Approve request' : 'Reject request'}
        </button>
        <button type="button" onClick={onClose} disabled={busy} className={SECONDARY_BUTTON}>Cancel</button>
      </div>
    </form>
  )
}

// #99 Outcome requests (Round 6): the admin's review list. Corrections and destination changes
// wait here until an admin approves or rejects them with a note. Nothing changes before a decision.
export default function OutcomeRequestsPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [status, setStatus] = useState('pending')
  const [requests, setRequests] = useState(null)
  const [error, setError] = useState(null)
  const [notice, setNotice] = useState('')
  const [open, setOpen] = useState(null) // { id, decision }
  const [version, setVersion] = useState(0)

  useEffect(() => {
    let active = true
    const query = status === 'all' ? '' : `?status=${status}`
    api(`/api/outcome-requests${query}`).then(
      ({ data }) => { if (active) { setRequests(data.requests || []); setError(null) } },
      (failed) => { if (active) setError(failed) },
    )
    return () => { active = false }
  }, [status, version])

  function changeStatus(value) {
    if (value === status) return
    setRequests(null)
    setError(null)
    setOpen(null)
    setStatus(value)
  }

  function retry() {
    setRequests(null)
    setError(null)
    setVersion((count) => count + 1)
  }

  function decided(message) {
    setOpen(null)
    setNotice(message)
    setRequests(null)
    setVersion((count) => count + 1)
  }

  const amount = (value, unit) => formatQuantity(value, unit, units)
  const rows = requestRows(requests || [], amount)

  return (
    <DashboardPage
      eyebrow="Food outcomes"
      title="Outcome requests"
      subtitle={`Corrections and destination changes waiting for an admin. Nothing changes until you approve or reject.${user && user.name ? ` Signed in as ${user.name}.` : ''}`}
    >
      <Notice>{notice}</Notice>
      <ListPanel
        title="Requests"
        shown={requests ? requests.length : null}
        controls={<FilterSelect label="Show" value={status} onChange={changeStatus} options={STATUS_OPTIONS} />}
      >
        {error && <PanelError what="the outcome requests" error={error} onRetry={retry} />}
        {!requests && !error && <PanelNote>Loading…</PanelNote>}
        {requests && requests.length === 0 && (
          <PanelEmpty title={status === 'pending' ? 'No requests are waiting.' : 'No requests here.'}>
            {status === 'pending'
              ? 'When a donor or coordinator asks for a correction or a destination change, it appears here.'
              : 'Try another status to see earlier requests.'}
          </PanelEmpty>
        )}
        {requests && rows.length > 0 && (
          <ul className="divide-y divide-gray-100">
            {rows.map((row, index) => {
              const request = requests[index]
              return (
                <li key={row.key} className="px-5 py-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-gray-900">
                        {row.typeLabel}{row.foodName ? ` · ${row.foodName}` : ''}
                      </p>
                      <p className="text-xs text-gray-500">
                        From {row.by || 'someone'}{row.at ? ` · ${formatDateTime(row.at)} BST` : ''}
                      </p>
                    </div>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${row.statusClass}`}>{row.statusLabel}</span>
                  </div>
                  <p className="mt-2 text-sm text-gray-900">{row.what}</p>
                  <p className="mt-1 text-sm text-gray-600">Reason: {row.reason}</p>
                  {row.decision && (
                    <p className="mt-2 rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-700">
                      <span className="font-medium">{row.decision.by}</span>
                      {row.decision.at ? ` · ${formatDateTime(row.decision.at)} BST` : ''}: {row.decision.note}
                    </p>
                  )}
                  {row.status === 'pending' && (
                    open && open.id === row.key ? (
                      <DecisionForm
                        request={request}
                        decision={open.decision}
                        onDone={decided}
                        onClose={() => setOpen(null)}
                      />
                    ) : (
                      <div className="mt-3 flex flex-wrap gap-3">
                        <button
                          type="button"
                          onClick={() => { setNotice(''); setOpen({ id: row.key, decision: 'approved' }) }}
                          className={PRIMARY_BUTTON}
                        >
                          Approve…
                        </button>
                        <button
                          type="button"
                          onClick={() => { setNotice(''); setOpen({ id: row.key, decision: 'rejected' }) }}
                          className={SECONDARY_BUTTON}
                        >
                          Reject…
                        </button>
                      </div>
                    )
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
