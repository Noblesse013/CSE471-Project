import { useState } from 'react'
import { api } from '../lib/api.js'
import { dhakaDay, distributionBody, distributionProblem, distributionSummary } from '../lib/foodOutcome.js'
import { useAction } from '../lib/useAction.js'
import { ActionPanel, INPUT } from './ActionPanel.jsx'
import { NoteBox } from './ContextCard.jsx'

const LABEL = 'block text-sm font-medium text-gray-800'
const HINT = 'mt-1 block text-xs font-normal text-gray-500'

// #99 "Record distribution", for the street outreach group that received the food: how much it
// handed out, to about how many people, where, and on which day. Totals only: there is nowhere to
// put a name, a phone number or a photo. It can be used again until nothing is left to record.
// `amount` writes a number with its unit; `decimals` says whether the unit takes decimals.
export default function RecordDistributionForm({ pickupId, outcome, unitName, decimals, amount, onDone, onClose }) {
  const [today] = useState(() => dhakaDay(new Date()))
  const deliveredOn = dhakaDay(outcome.deliveredAt)
  const [form, setForm] = useState(() => ({
    quantity: String(outcome.remaining),
    peopleServed: '',
    area: '',
    distributedOn: today,
  }))
  const { busy, error, setError, run } = useAction(onDone)
  // An earlier "can't save" message goes as soon as anything changes, so it never contradicts the total.
  const change = (field) => (event) => {
    setError('')
    setForm((current) => ({ ...current, [field]: event.target.value }))
  }
  const summary = distributionSummary(form, outcome, amount)

  const save = () => {
    const problem = distributionProblem(form, { remaining: outcome.remaining, decimals, deliveredOn, today, amount })
    if (problem) return setError(problem)
    return run(async () => {
      const { message } = await api(`/api/pickups/${pickupId}/outcome/distributions`, { method: 'POST', body: distributionBody(form) })
      return message || 'Distribution saved.'
    })
  }

  return (
    <ActionPanel title="Record Distribution" saveLabel="Save Distribution" busy={busy} error={error} onSave={save} onClose={onClose}>
      <p className="text-sm text-gray-600">
        Only totals are recorded. Don&apos;t write down names, phone numbers or photos of the people you gave food to.
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={LABEL}>
          How much did you hand out? · {unitName} · required
          <input
            type="number" inputMode="decimal" min="0" step={decimals ? 'any' : '1'}
            value={form.quantity} onChange={change('quantity')} className={INPUT}
          />
          <span className={HINT}>{amount(outcome.remaining)} left to record.</span>
        </label>
        <label className={LABEL}>
          About how many people? · required
          <input
            type="number" inputMode="numeric" min="1" step="1"
            value={form.peopleServed} onChange={change('peopleServed')} className={INPUT}
          />
          <span className={HINT}>A rough count is fine.</span>
        </label>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={LABEL}>
          Area · required
          <input type="text" value={form.area} onChange={change('area')} maxLength={100} className={INPUT} />
          <span className={HINT}>Where you handed it out, such as a station or a street corner.</span>
        </label>
        <label className={LABEL}>
          Date · required
          <input
            type="date" min={deliveredOn} max={today}
            value={form.distributedOn} onChange={change('distributedOn')} className={INPUT}
          />
        </label>
      </div>
      {summary && (
        <NoteBox tone="green" title="What will be recorded">
          <p>{summary.entry}</p>
          <p>{summary.total} {summary.left}</p>
        </NoteBox>
      )}
    </ActionPanel>
  )
}
