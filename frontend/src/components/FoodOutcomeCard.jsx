import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatQuantity, unitLabel, unitTakesDecimals } from '../lib/food.js'
import { confirmationDetails, distributionRows, lostRows, outcomeHeadline, outcomeRows, peopleText } from '../lib/foodOutcome.js'
import { formatDateTime } from '../lib/pickups.js'
import ConfirmArrivalForm from './ConfirmArrivalForm.jsx'
import { NoteBox } from './ContextCard.jsx'
import { Notice, PRIMARY_BUTTON, SECONDARY_BUTTON } from './Dashboard.jsx'
import RecordDistributionForm from './RecordDistributionForm.jsx'
import RecordLostFoodForm from './RecordLostFoodForm.jsx'

const CARD = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm'

// #99 What happened to the food after delivery, on a delivered pickup's page: the amount delivered,
// each recorded part, and what is still to record. The orphanage that received it confirms what
// arrived here, the street outreach group records what it handed out, and either coordinator records
// lost food (disposal or a later shortage), when the server says this user may. `refreshKey` reloads
// it when the pickup changes.
export default function FoodOutcomeCard({ pickupId, units, refreshKey }) {
  const [outcome, setOutcome] = useState(null)
  const [error, setError] = useState('')
  const [openForm, setOpenForm] = useState('') // '', 'confirm', 'distribute', 'dispose' or 'shortage'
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
  const handedOut = distributionRows(outcome, amount)
  const lost = lostRows(outcome, amount)
  const actions = (outcome && outcome.actions) || {}
  const confirmation = outcome && outcome.confirmation

  function saved(message) {
    setOpenForm('')
    setNotice(message)
    setSaves((count) => count + 1)
  }
  const open = (name) => () => {
    setNotice('')
    setOpenForm(name)
  }
  const formProps = outcome && {
    pickupId,
    outcome,
    unitName: unitLabel(outcome.unit, units),
    // Until the unit list loads, allow decimals and let the server check.
    decimals: units ? unitTakesDecimals(outcome.unit, units) : true,
    amount,
    onDone: saved,
    onClose: () => setOpenForm(''),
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
          {handedOut.length > 0 && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <p className="text-xs text-gray-500">Handed out · {peopleText(outcome.peopleServed)} in total</p>
              <ul className="mt-1 divide-y divide-gray-100">
                {handedOut.map((row) => (
                  <li key={row.key} className="py-2 text-sm sm:flex sm:items-baseline sm:justify-between sm:gap-4">
                    <p className="text-gray-900">{row.area} <span className="text-gray-500">· {row.day}</span></p>
                    <p className="font-semibold text-gray-900">
                      {row.amount} <span className="font-normal text-gray-500">· {row.people}</span>
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {lost.length > 0 && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <p className="text-xs text-gray-500">Lost food</p>
              <ul className="mt-1 divide-y divide-gray-100">
                {lost.map((row) => (
                  <li key={row.key} className="py-2 text-sm sm:flex sm:items-baseline sm:justify-between sm:gap-4">
                    <div>
                      <p className="text-gray-900">
                        {row.label} <span className="text-gray-500">· {row.day}{row.by ? ` · ${row.by}` : ''}</span>
                      </p>
                      <p className="text-xs text-gray-500">
                        {row.reason}{row.note ? ` — ${row.note}` : ''}
                      </p>
                    </div>
                    <p className="font-semibold text-gray-900">{row.amount}</p>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {headline && (
            <div className="mt-4"><NoteBox tone={headline.tone} title={headline.title}>{headline.text}</NoteBox></div>
          )}
          <Notice>{notice}</Notice>
          {actions.confirm && !openForm && (
            <div className="mt-4">
              <button type="button" onClick={open('confirm')} className={PRIMARY_BUTTON}>Confirm what arrived</button>
            </div>
          )}
          {actions.distribute && !openForm && (
            <div className="mt-4">
              <button type="button" onClick={open('distribute')} className={PRIMARY_BUTTON}>Record distribution</button>
            </div>
          )}
          {(actions.dispose || actions.shortage) && !openForm && (
            <div className="mt-4 flex flex-wrap gap-3">
              {actions.dispose && (
                <button type="button" onClick={open('dispose')} className={SECONDARY_BUTTON}>Record disposal</button>
              )}
              {actions.shortage && (
                <button type="button" onClick={open('shortage')} className={SECONDARY_BUTTON}>Record shortage</button>
              )}
            </div>
          )}
          {actions.confirm && openForm === 'confirm' && <ConfirmArrivalForm {...formProps} />}
          {actions.distribute && openForm === 'distribute' && <RecordDistributionForm {...formProps} />}
          {actions.dispose && openForm === 'dispose' && <RecordLostFoodForm {...formProps} kind="disposal" />}
          {actions.shortage && openForm === 'shortage' && <RecordLostFoodForm {...formProps} kind="shortage" />}
        </>
      )}
    </section>
  )
}
