import { useState } from 'react'
import { api } from '../lib/api.js'
import {
  DISPOSAL_REASON_LABELS, disposalBody, disposalProblem, shortageBody, shortageProblem,
} from '../lib/foodOutcome.js'
import { useAction } from '../lib/useAction.js'
import { ActionPanel, INPUT } from './ActionPanel.jsx'

const LABEL = 'block text-sm font-medium text-gray-800'
const HINT = 'mt-1 block text-xs font-normal text-gray-500'

// #99 "Record disposal" and "Record shortage" (Round 4), for the coordinator who received the food.
// A disposal is food thrown away (spoiled, unsafe, expired or other); a shortage is food found
// missing after delivery. Both come out of what is still remaining, and both keep an optional note.
// `kind` is 'disposal' or 'shortage'; `amount` writes a number with its unit.
export default function RecordLostFoodForm({ pickupId, outcome, unitName, decimals, amount, kind, onDone, onClose }) {
  const disposal = kind === 'disposal'
  const [form, setForm] = useState(() => ({ quantity: String(outcome.remaining), reason: '', note: '' }))
  const { busy, error, setError, run } = useAction(onDone)
  // An earlier "can't save" message goes as soon as anything changes.
  const change = (field) => (event) => {
    setError('')
    setForm((current) => ({ ...current, [field]: event.target.value }))
  }

  const save = () => {
    const options = { remaining: outcome.remaining, decimals, amount }
    const problem = disposal ? disposalProblem(form, options) : shortageProblem(form, options)
    if (problem) return setError(problem)
    return run(async () => {
      const path = disposal ? 'disposals' : 'shortages'
      const body = disposal ? disposalBody(form) : shortageBody(form)
      const { message } = await api(`/api/pickups/${pickupId}/outcome/${path}`, { method: 'POST', body })
      return message || (disposal ? 'Disposal saved.' : 'Shortage saved.')
    })
  }

  return (
    <ActionPanel
      title={disposal ? 'Record Disposal' : 'Record Shortage'}
      saveLabel={disposal ? 'Save Disposal' : 'Save Shortage'}
      busy={busy}
      error={error}
      onSave={save}
      onClose={onClose}
    >
      <p className="text-sm text-gray-600">
        {disposal
          ? 'Food that has to be thrown away comes out of what is still left to record. The donor is told.'
          : 'Food found missing after delivery comes out of what is still left to record. The donor is told.'}
      </p>
      <label className={LABEL}>
        How much {disposal ? 'was thrown away' : 'was found missing'}? · {unitName} · required
        <input
          type="number" inputMode="decimal" min="0" step={decimals ? 'any' : '1'}
          value={form.quantity} onChange={change('quantity')} className={INPUT}
        />
        <span className={HINT}>{amount(outcome.remaining)} left to record.</span>
      </label>
      {disposal ? (
        <label className={LABEL}>
          Why was it thrown away? · required
          <select value={form.reason} onChange={change('reason')} className={INPUT}>
            <option value="">Choose a reason</option>
            {Object.entries(DISPOSAL_REASON_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
      ) : (
        <label className={LABEL}>
          Why was it missing? · required
          <input
            type="text" value={form.reason} onChange={change('reason')} maxLength={300}
            placeholder="e.g. left behind at the kitchen" className={INPUT}
          />
          <span className={HINT}>A short reason, so the record can be understood later.</span>
        </label>
      )}
      <label className={LABEL}>
        Note · optional
        <textarea
          value={form.note} onChange={change('note')} maxLength={500} rows={2}
          placeholder="Anything else the donor should know" className={INPUT}
        />
        <span className={HINT}>Keep it to 500 characters.</span>
      </label>
    </ActionPanel>
  )
}
