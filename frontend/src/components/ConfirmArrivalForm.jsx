import { useState } from 'react'
import { api } from '../lib/api.js'
import {
  DISPUTE_REASON_LABELS, arrivalAmounts, arrivalBody, arrivalProblem, arrivalSummary,
} from '../lib/foodOutcome.js'
import { useAction } from '../lib/useAction.js'
import { ActionPanel, INPUT } from './ActionPanel.jsx'
import ConfirmDialog from './ConfirmDialog.jsx'
import { NoteBox } from './ContextCard.jsx'

const LABEL = 'block text-sm font-medium text-gray-800'

// #99 "Confirm what arrived", for the orphanage that received the food: how much arrived, how much
// it accepted, and anything it rejected as unsafe or disputes. Whatever is left stays to record
// later. It can be saved only once, so there is a review step first, like Cancel pickup.
// `amount` writes a number with its unit; `decimals` says whether the unit takes decimals.
export default function ConfirmArrivalForm({ pickupId, outcome, unitName, decimals, amount, onDone, onClose }) {
  const [form, setForm] = useState(() => ({
    received: String(outcome.delivered),
    accepted: String(outcome.delivered),
    rejectedUnsafe: '',
    safetyReason: '',
    disputed: '',
    disputeReason: '',
    disputeDetails: '',
    note: '',
  }))
  const [reviewing, setReviewing] = useState(false)
  const { busy, error, setError, run } = useAction(onDone)
  // An earlier "can't save" message goes as soon as the amounts change, so it never contradicts the summary.
  const change = (field) => (event) => {
    setError('')
    setForm((current) => ({ ...current, [field]: event.target.value }))
  }
  const amounts = arrivalAmounts(form, outcome.delivered)
  const summary = arrivalSummary(amounts, amount)
  const step = decimals ? 'any' : '1'

  const review = () => {
    const problem = arrivalProblem(form, { delivered: outcome.delivered, decimals, amount })
    if (problem) return setError(problem)
    setError('')
    return setReviewing(true)
  }
  const confirm = () => run(async () => {
    const { message } = await api(`/api/pickups/${pickupId}/outcome/confirm`, { method: 'POST', body: arrivalBody(form) })
    setReviewing(false)
    return message || 'What arrived is confirmed.'
  })

  const amountField = (field, label) => (
    <label className={LABEL}>
      {label} · {unitName}
      <input type="number" inputMode="decimal" min="0" step={step} value={form[field]} onChange={change(field)} className={INPUT} />
    </label>
  )

  return (
    <ActionPanel
      title="Confirm What Arrived"
      saveLabel="Review Confirmation"
      busy={busy}
      error={reviewing ? '' : error}
      onSave={review}
      onClose={onClose}
    >
      <label className={LABEL}>
        How much arrived · {unitName} · required
        <input type="number" inputMode="decimal" min="0" step={step} value={form.received} onChange={change('received')} className={INPUT} />
        <span className="mt-1 block text-xs font-normal text-gray-500">
          {amount(outcome.delivered)} delivered. Anything that didn&apos;t arrive is counted as a shortage.
        </span>
      </label>
      <div className="grid gap-4 sm:grid-cols-3">
        {amountField('accepted', 'Accepted')}
        {amountField('rejectedUnsafe', 'Rejected as unsafe')}
        {amountField('disputed', 'Disputed')}
      </div>
      {amounts.rejectedUnsafe > 0 && (
        <>
          <label className={LABEL}>
            Why was it unsafe? · required
            <input type="text" value={form.safetyReason} onChange={change('safetyReason')} maxLength={300} className={INPUT} />
          </label>
          <NoteBox tone="red" title="Unsafe food is never passed on">
            Food rejected as unsafe is only recorded here. It doesn&apos;t go back on the food post or to anyone else.
          </NoteBox>
        </>
      )}
      {amounts.disputed > 0 && (
        <div className="grid gap-4 sm:grid-cols-2">
          <label className={LABEL}>
            Dispute reason · required
            <select value={form.disputeReason} onChange={change('disputeReason')} className={INPUT}>
              <option value="">Choose a reason</option>
              {Object.entries(DISPUTE_REASON_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className={LABEL}>
            What is wrong? · required
            <input type="text" value={form.disputeDetails} onChange={change('disputeDetails')} maxLength={1000} className={INPUT} />
          </label>
        </div>
      )}
      <label className={LABEL}>
        Note <span className="font-normal text-gray-500">· optional</span>
        <input type="text" value={form.note} onChange={change('note')} maxLength={500} className={INPUT} />
      </label>
      {summary && (
        <NoteBox tone={amounts.undecided > 0 ? 'amber' : 'green'} title="What will be recorded">
          {summary}{amounts.undecided > 0 ? ' What isn’t decided yet stays as still to record.' : ''}
        </NoteBox>
      )}
      <ConfirmDialog
        open={reviewing}
        title="Confirm what arrived"
        confirmLabel="Confirm"
        cancelLabel="Go back"
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setReviewing(false)}
      >
        <p><span className="font-medium">{outcome.foodName}</span> · {amount(outcome.delivered)} delivered</p>
        <p>{summary}</p>
        <p>You can confirm this only once.</p>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
      </ConfirmDialog>
    </ActionPanel>
  )
}
