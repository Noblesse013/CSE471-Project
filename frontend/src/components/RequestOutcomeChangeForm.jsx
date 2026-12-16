import { useState } from 'react'
import { api } from '../lib/api.js'
import {
  OUTCOME_PART_LABELS, correctionBody, correctionForm, correctionProblem, destinationBody, destinationForm,
  destinationProblem,
} from '../lib/foodOutcome.js'
import { useAction } from '../lib/useAction.js'
import { ActionPanel, INPUT } from './ActionPanel.jsx'

const LABEL = 'block text-sm font-medium text-gray-800'
const HINT = 'mt-1 block text-xs font-normal text-gray-500'

// #99 "Request correction" and "Request destination change" (Round 6). Nothing changes until an
// admin approves the request; the food stays as it is until then. `amount` writes a number with
// its unit, and `decimals` says whether the unit takes decimals.
export default function RequestOutcomeChangeForm({ pickupId, outcome, unitName, decimals, amount, kind, onDone, onClose }) {
  const correction = kind === 'correction'
  const [form, setForm] = useState(() => (correction ? correctionForm(outcome) : destinationForm(outcome)))
  const { busy, error, setError, run } = useAction(onDone)

  const change = (field) => (event) => {
    setError('')
    setForm((current) => ({ ...current, [field]: event.target.value }))
  }
  const togglePart = (part) => () => {
    setError('')
    setForm((current) => ({ ...current, checked: { ...current.checked, [part]: !current.checked[part] } }))
  }
  const changeValue = (part) => (event) => {
    setError('')
    setForm((current) => ({ ...current, values: { ...current.values, [part]: event.target.value } }))
  }

  const save = () => {
    const problem = correction
      ? correctionProblem(form, { delivered: outcome.delivered, decimals, amount })
      : destinationProblem(form, { remaining: outcome.remaining, decimals, amount })
    if (problem) return setError(problem)
    return run(async () => {
      const body = correction ? correctionBody(form) : destinationBody(form)
      const { message } = await api(`/api/pickups/${pickupId}/outcome-requests`, { method: 'POST', body })
      return message || 'Request sent to an admin for review.'
    })
  }

  return (
    <ActionPanel
      title={correction ? 'Request Correction' : 'Request Destination Change'}
      saveLabel="Send Request"
      busy={busy}
      error={error}
      onSave={save}
      onClose={onClose}
    >
      <p className="text-sm text-gray-600">
        {correction
          ? 'Tick the amounts that are wrong and enter what they should be. An admin reviews the request before anything changes.'
          : 'Ask an admin to move what is still remaining to another coordinator. Nothing moves until an admin approves.'}
      </p>
      {correction ? (
        <fieldset>
          <legend className={LABEL}>Amounts to correct · {unitName}</legend>
          <div className="mt-2 space-y-2">
            {Object.entries(OUTCOME_PART_LABELS).map(([part, label]) => (
              <div key={part} className="grid grid-cols-[minmax(0,1fr)_7rem] items-center gap-3">
                <label className="flex items-center gap-2 text-sm text-gray-800">
                  <input
                    type="checkbox" checked={Boolean(form.checked[part])} onChange={togglePart(part)}
                    className="h-4 w-4 rounded border-gray-300"
                  />
                  {label}
                  <span className="text-xs text-gray-500">now {amount((outcome.parts && outcome.parts[part]) || 0)}</span>
                </label>
                <input
                  type="number" inputMode="decimal" min="0" step={decimals ? 'any' : '1'}
                  aria-label={`Corrected ${label}`} disabled={!form.checked[part]}
                  value={form.values[part]} onChange={changeValue(part)}
                  className={`${INPUT} mt-0 disabled:bg-gray-100 disabled:text-gray-400`}
                />
              </div>
            ))}
          </div>
          <span className={HINT}>The corrected amounts can add up to at most {amount(outcome.delivered)} delivered.</span>
        </fieldset>
      ) : (
        <>
          <label className={LABEL}>
            Send to · required
            <select value={form.destinationCoordinator} onChange={change('destinationCoordinator')} className={INPUT}>
              <option value="">Choose a coordinator</option>
              {(outcome.destinations || []).map((destination) => (
                <option key={destination._id} value={destination._id}>{destination.name}</option>
              ))}
            </select>
          </label>
          <label className={LABEL}>
            How much should be moved? · {unitName} · required
            <input
              type="number" inputMode="decimal" min="0" step={decimals ? 'any' : '1'}
              value={form.quantity} onChange={change('quantity')} className={INPUT}
            />
            <span className={HINT}>{amount(outcome.remaining)} still remaining.</span>
          </label>
        </>
      )}
      <label className={LABEL}>
        Why is this change needed? · required
        <textarea
          value={form.reason} onChange={change('reason')} maxLength={1000} rows={3}
          placeholder="e.g. the kitchen counted the wrong amount" className={INPUT}
        />
        <span className={HINT}>An admin reads this before deciding. Keep it to 1000 characters.</span>
      </label>
    </ActionPanel>
  )
}
