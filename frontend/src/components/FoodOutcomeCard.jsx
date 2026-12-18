import { useEffect, useState } from 'react'
import { api } from '../lib/api.js'
import { formatQuantity, unitLabel, unitTakesDecimals } from '../lib/food.js'
import {
  confirmationDetails, distributionRows, lostRows, outcomeFoodLine, outcomeHeadline, outcomeRows, peopleText, requestRows,
} from '../lib/foodOutcome.js'
import { formatDateTime } from '../lib/pickups.js'
import ConfirmArrivalForm from './ConfirmArrivalForm.jsx'
import { NoteBox } from './ContextCard.jsx'
import { Notice, PRIMARY_BUTTON, SECONDARY_BUTTON } from './Dashboard.jsx'
import RecordDistributionForm from './RecordDistributionForm.jsx'
import RecordLostFoodForm from './RecordLostFoodForm.jsx'
import RequestOutcomeChangeForm from './RequestOutcomeChangeForm.jsx'

const CARD = 'rounded-xl border border-gray-200 bg-white p-5 shadow-sm'

// #99 What happened to the food after delivery, on a delivered pickup's page: the amount delivered,
// each recorded part, and what is still to record. The orphanage that received it confirms what
// arrived here, the street outreach group records what it handed out, and either coordinator records
// lost food (disposal or a later shortage), when the server says this user may. `refreshKey` reloads
// it when the pickup changes. `showFood` names the food, its donor and its receiver, for the outcome's
// own page under History, where the pickup details aren't shown.
export default function FoodOutcomeCard({ pickupId, units, refreshKey, showFood = false }) {
  const [outcome, setOutcome] = useState(null)
  const [requests, setRequests] = useState(null)
  const [requestsError, setRequestsError] = useState('')
  const [error, setError] = useState('')
  const [openForm, setOpenForm] = useState('') // '', 'confirm', 'distribute', 'dispose', 'shortage', 'correction' or 'destination'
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

  useEffect(() => {
    let active = true
    api(`/api/pickups/${pickupId}/outcome-requests`).then(
      ({ data }) => { if (active) { setRequests(data.requests || []); setRequestsError('') } },
      (failed) => { if (active) setRequestsError(failed.message) },
    )
    return () => { active = false }
  }, [pickupId, refreshKey, saves])

  const amount = (quantity) => formatQuantity(quantity, outcome.unit, units)
  const headline = outcomeHeadline(outcome, amount)
  const details = confirmationDetails(outcome, amount)
  const handedOut = distributionRows(outcome, amount)
  const lost = lostRows(outcome, amount)
  const requestList = outcome
    ? requestRows(requests || [], (value, unit) => formatQuantity(value, unit || outcome.unit, units))
    : []
  const pendingTypes = new Set((requests || []).filter((request) => request.status === 'pending').map((request) => request.type))
  const actions = (outcome && outcome.actions) || {}
  const confirmation = outcome && outcome.confirmation
  const canRequestCorrection = Boolean(actions.requestCorrection) && !pendingTypes.has('correction')
  const canRequestDestination = Boolean(actions.requestDestination) && !pendingTypes.has('destination_change')
    && Boolean(outcome && outcome.destinations && outcome.destinations.length > 0)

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
          {showFood && <p className="mt-0.5 text-sm font-medium text-gray-900">{outcomeFoodLine(outcome)}</p>}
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
          {requestList.length > 0 && (
            <div className="mt-4 border-t border-gray-100 pt-4">
              <p className="text-xs text-gray-500">Change requests</p>
              <ul className="mt-1 divide-y divide-gray-100">
                {requestList.map((row) => (
                  <li key={row.key} className="py-2 text-sm">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-gray-900">
                        {row.typeLabel} <span className="text-gray-500">· {row.by}{row.at ? ` · ${formatDateTime(row.at)} BST` : ''}</span>
                      </p>
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${row.statusClass}`}>{row.statusLabel}</span>
                    </div>
                    <p className="text-xs text-gray-600">{row.what}</p>
                    <p className="text-xs text-gray-500">Reason: {row.reason}</p>
                    {row.decision && (
                      <p className="text-xs text-gray-500">
                        {row.decision.by}{row.decision.at ? ` · ${formatDateTime(row.decision.at)} BST` : ''}: {row.decision.note}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {requestsError && (
            <p role="alert" className="mt-2 text-sm text-red-700">Couldn&apos;t load change requests: {requestsError}</p>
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
          {(canRequestCorrection || canRequestDestination) && !openForm && (
            <div className="mt-4 flex flex-wrap gap-3">
              {canRequestCorrection && (
                <button type="button" onClick={open('correction')} className={SECONDARY_BUTTON}>Request correction</button>
              )}
              {canRequestDestination && (
                <button type="button" onClick={open('destination')} className={SECONDARY_BUTTON}>Request destination change</button>
              )}
            </div>
          )}
          {actions.confirm && openForm === 'confirm' && <ConfirmArrivalForm {...formProps} />}
          {actions.distribute && openForm === 'distribute' && <RecordDistributionForm {...formProps} />}
          {actions.dispose && openForm === 'dispose' && <RecordLostFoodForm {...formProps} kind="disposal" />}
          {actions.shortage && openForm === 'shortage' && <RecordLostFoodForm {...formProps} kind="shortage" />}
          {canRequestCorrection && openForm === 'correction' && <RequestOutcomeChangeForm {...formProps} kind="correction" />}
          {canRequestDestination && openForm === 'destination' && <RequestOutcomeChangeForm {...formProps} kind="destination_change" />}
        </>
      )}
    </section>
  )
}
