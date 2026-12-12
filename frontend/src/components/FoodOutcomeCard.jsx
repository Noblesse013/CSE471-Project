import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatQuantity } from '../lib/food.js'
import { outcomeHeadline, outcomeRows } from '../lib/foodOutcome.js'
import { formatDateTime } from '../lib/pickups.js'
import { NoteBox } from './ContextCard.jsx'

const CARD = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm'

// #99 What happened to the food after delivery, on a delivered pickup's page: the amount delivered,
// each recorded part, and what is still to record. `refreshKey` reloads it when the pickup changes.
export default function FoodOutcomeCard({ pickupId, units, refreshKey }) {
  const [outcome, setOutcome] = useState(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    api(`/api/pickups/${pickupId}/outcome`).then(
      ({ data }) => { if (active) { setOutcome(data); setError('') } },
      (failed) => { if (active) setError(failed.message) },
    )
    return () => { active = false }
  }, [pickupId, refreshKey])

  const amount = (quantity) => formatQuantity(quantity, outcome.unit, units)
  const headline = outcomeHeadline(outcome, amount)

  return (
    <section className={CARD} aria-labelledby="food-outcome-heading">
      <h2 id="food-outcome-heading" className="text-lg font-semibold text-gray-900">Food outcome</h2>
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      {!outcome && !error && <p className="mt-2 text-sm text-gray-500">Loading…</p>}
      {outcome && (
        <>
          <p className="mt-0.5 text-sm text-gray-600">
            What happened to the food after delivery{outcome.deliveredAt ? ` · delivered ${formatDateTime(outcome.deliveredAt)} BST` : ''}
          </p>
          <dl className="mt-4 grid gap-4 sm:grid-cols-3">
            {outcomeRows(outcome).map((row) => (
              <div key={row.key}>
                <dt className="text-xs text-gray-500">{row.label}</dt>
                <dd className="mt-0.5 text-sm font-semibold text-gray-900">{amount(row.quantity)}</dd>
              </div>
            ))}
          </dl>
          {headline && (
            <div className="mt-4"><NoteBox tone={headline.tone} title={headline.title}>{headline.text}</NoteBox></div>
          )}
        </>
      )}
    </section>
  )
}
