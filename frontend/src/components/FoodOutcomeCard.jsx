import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatQuantity, unitLabel, unitTakesDecimals } from '../lib/food.js'
import { confirmationDetails, outcomeHeadline, outcomeRows } from '../lib/foodOutcome.js'
import { formatDateTime } from '../lib/pickups.js'
import ConfirmArrivalForm from './ConfirmArrivalForm.jsx'
import { NoteBox } from './ContextCard.jsx'
import { Notice, PRIMARY_BUTTON } from './Dashboard.jsx'

const CARD = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm'

// #99 What happened to the food after delivery, on a delivered pickup's page: the amount delivered,
// each recorded part, and what is still to record. The orphanage that received it confirms what
// arrived here, when the server says this user may. `refreshKey` reloads it when the pickup changes.
export default function FoodOutcomeCard({ pickupId, units, refreshKey }) {
  const [outcome, setOutcome] = useState(null)
  const [error, setError] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [notice, setNotice] = useState('')
  const [saves, setSaves] = useState(0)

  useEffect(() => {
    let active = true
    api(`/api/pickups/${pickupId}/outcome`).then(
      ({ data }) => { if (active) { setOutcome(data); setError('') } },
      (failed) => { if (active) setError(failed.message) },
    )
    return () => { active = false }
  }, [pickupId, refreshKey, saves])

  const amount = (quantity) => formatQuantity(quantity, outcome.unit, units)
  const headline = outcomeHeadline(outcome, amount)
  const details = confirmationDetails(outcome, amount)
  const canConfirm = Boolean(outcome && outcome.actions && outcome.actions.confirm)
  const confirmation = outcome && outcome.confirmation

  function confirmed(message) {
    setConfirming(false)
    setNotice(message)
    setSaves((count) => count + 1)
  }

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
          {confirmation && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <p className="text-xs text-gray-500">
                Confirmed{confirmation.by ? ` by ${confirmation.by.name}` : ''} · {formatDateTime(confirmation.at)} BST
              </p>
              <dl className="mt-2 grid gap-3 sm:grid-cols-2">
                {details.map((row) => (
                  <div key={row.key}>
                    <dt className="text-xs text-gray-500">{row.label}</dt>
                    <dd className="mt-0.5 text-sm text-gray-900">{row.text}</dd>
                  </div>
                ))}
              </dl>
            </div>
          )}
          {headline && (
            <div className="mt-4"><NoteBox tone={headline.tone} title={headline.title}>{headline.text}</NoteBox></div>
          )}
          <Notice>{notice}</Notice>
          {canConfirm && !confirming && (
            <div className="mt-4">
              <button type="button" onClick={() => { setNotice(''); setConfirming(true) }} className={PRIMARY_BUTTON}>
                Confirm what arrived
              </button>
            </div>
          )}
          {canConfirm && confirming && (
            <ConfirmArrivalForm
              pickupId={pickupId}
              outcome={outcome}
              unitName={unitLabel(outcome.unit, units)}
              // Until the unit list loads, allow decimals and let the server check.
              decimals={units ? unitTakesDecimals(outcome.unit, units) : true}
              amount={amount}
              onDone={confirmed}
              onClose={() => setConfirming(false)}
            />
          )}
        </>
      )}
    </section>
  )
}
