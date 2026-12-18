import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import AiUsage from './AiUsage.jsx'
import { api } from '../lib/api.js'
import { BUDGET_CATEGORY_LABELS, isPlanLimit, latestBatch } from '../lib/ai.js'
import { formatTaka, roundMoney } from '../lib/events.js'
import { UPGRADE_PATH } from '../lib/plans.js'

// Compare budgets (#71): AI suggests budget options for the event, shown side by side with their
// amounts per category. The host applies one (which sets the event's budget) or none. How many
// options AI gives depends on the plan: Starter 1, Plus 2, Pro 5, Enterprise 10.
//
// Each option is an AI suggestion (#69), so applying it uses the same rules as editing the budget by
// hand, and the others in the comparison are closed. One click on "Compare" is one AI request.
export default function AiBudgetOptions({ event, onApplied }) {
  const [options, setOptions] = useState([])
  const [asking, setAsking] = useState(false)
  const [applying, setApplying] = useState(null) // suggestion id
  const [error, setError] = useState(null)
  const [aiRuns, setAiRuns] = useState(0)

  // A comparison the host hasn't decided on yet is shown again after a reload.
  useEffect(() => {
    let active = true
    api(`/api/ai/suggestions?event=${event._id}&status=pending`).then(
      ({ data }) => { if (active) setOptions(latestBatch(data, 'budget')) },
      () => {},
    )
    return () => { active = false }
  }, [event._id])

  async function compare() {
    setAsking(true)
    setError(null)
    try {
      const { data } = await api(`/api/events/${event._id}/ai/budget-options`, { method: 'POST', body: {} })
      setOptions(data.suggestions)
    } catch (askError) {
      setError(askError)
    } finally {
      setAsking(false)
      setAiRuns((n) => n + 1)
    }
  }

  async function apply(option) {
    setApplying(option._id)
    setError(null)
    try {
      const { data, message } = await api(`/api/ai/suggestions/${option._id}/apply`, { method: 'POST' })
      // The server closed the other options of this comparison.
      setOptions((current) => current.map((o) => ({ ...o, status: o._id === option._id ? 'applied' : 'discarded' })))
      onApplied(data.event, message)
    } catch (applyError) {
      setError(applyError)
    } finally {
      setApplying(null)
    }
  }

  const open = options.some((o) => o.status === 'pending')
  const columns = Math.max(options.length, 1)

  return (
    <section className="mt-8" aria-labelledby="ai-budget-heading">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 id="ai-budget-heading" className="text-lg font-semibold text-gray-900">Compare budgets with AI</h2>
          <p className="text-sm text-gray-600">
            AI suggests budgets for this event with the amount for each part. Nothing changes until you apply one.
          </p>
        </div>
        <button
          type="button" onClick={compare} disabled={asking || applying !== null}
          className="rounded-md bg-violet-700 px-4 py-2 text-sm font-medium text-white hover:bg-violet-800 disabled:opacity-60"
        >
          {asking ? 'Asking AI…' : options.length ? 'Ask again' : '✨ Compare budgets'}
        </button>
      </div>
      <div className="mt-1"><AiUsage refreshKey={aiRuns} /></div>

      {error && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {error.message}
          {isPlanLimit(error) && <> <Link to={UPGRADE_PATH} className="font-medium underline">See plans</Link></>}
        </p>
      )}

      {options.length > 0 && (
        <div className="mt-4 overflow-x-auto pb-2">
          <ul className="grid gap-3" style={{ gridTemplateColumns: `repeat(${columns}, minmax(14rem, 1fr))` }}>
            {options.map((option) => (
              <BudgetOption
                key={option._id}
                option={option}
                currentBudget={event.budget}
                busy={applying === option._id}
                disabled={asking || applying !== null || !open}
                onApply={() => apply(option)}
              />
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

function BudgetOption({ option, currentBudget, busy, disabled, onApply }) {
  const { label, total, categories, reason } = option.output
  const difference = roundMoney(total - currentBudget)
  const chosen = option.status === 'applied'
  return (
    <li className={`flex flex-col rounded-xl border bg-white p-4 ${chosen ? 'border-emerald-500 ring-1 ring-emerald-500' : 'border-violet-200'}`}>
      <h3 className="font-semibold text-gray-900">{label}</h3>
      <p className="mt-1 text-2xl font-semibold text-gray-900">{formatTaka(total)}</p>
      <p className={`text-xs ${difference > 0 ? 'text-amber-700' : difference < 0 ? 'text-emerald-700' : 'text-gray-500'}`}>
        {difference === 0 ? 'Same as your budget now' : `${difference > 0 ? '+' : '−'}${formatTaka(Math.abs(difference))} compared with now (${formatTaka(currentBudget)})`}
      </p>
      <dl className="mt-3 space-y-1 text-sm">
        {Object.entries(categories).map(([key, amount]) => (
          <div key={key} className="flex justify-between gap-2">
            <dt className="text-gray-600">{BUDGET_CATEGORY_LABELS[key] || key}</dt>
            <dd className="text-gray-900">{formatTaka(amount)}</dd>
          </div>
        ))}
      </dl>
      <p className="mt-3 flex-1 text-sm text-gray-700">{reason}</p>
      <div className="mt-4">
        {option.status === 'pending' ? (
          <button
            type="button" onClick={onApply} disabled={disabled}
            className="w-full rounded-md bg-emerald-700 px-3 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
          >
            {busy ? 'Applying…' : `Apply ${formatTaka(total)}`}
          </button>
        ) : (
          <p className="text-sm text-gray-600">{chosen ? '✓ Applied as your budget' : 'Not chosen'}</p>
        )}
      </div>
    </li>
  )
}
