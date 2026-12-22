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

// A part of the card under a thin line, with a small grey title.
function Section({ title, children }) {
  return (
    <div className="mt-4 border-t border-gray-100 pt-4">
      <p className="text-xs text-gray-500">{title}</p>
      {children}
    </div>
  )
}

// "Food outcome" on a delivered pickup's page: the amounts, what was recorded, and the buttons
// this user may use. The server decides the buttons (`outcome.actions`).
//   refreshKey: reloads the card when the pickup changes
//   showFood:   also names the food, donor and receiver (for the page opened from History)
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
  // The buttons, one row per group. `show` comes from the server's `actions`.
  const buttonRows = [
    [{ form: 'confirm', label: 'Confirm what arrived', show: actions.confirm, primary: true }],
    [{ form: 'distribute', label: 'Record distribution', show: actions.distribute, primary: true }],
    [
      { form: 'dispose', label: 'Record disposal', show: actions.dispose },
      { form: 'shortage', label: 'Record shortage', show: actions.shortage },
    ],
    [
      { form: 'correction', label: 'Request correction', show: canRequestCorrection },
      { form: 'destination', label: 'Request destination change', show: canRequestDestination },
    ],
  ]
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
  // The form each button opens (only while the server still allows it).
  const forms = outcome && {
    confirm: actions.confirm && <ConfirmArrivalForm {...formProps} />,
    distribute: actions.distribute && <RecordDistributionForm {...formProps} />,
    dispose: actions.dispose && <RecordLostFoodForm {...formProps} kind="disposal" />,
    shortage: actions.shortage && <RecordLostFoodForm {...formProps} kind="shortage" />,
    correction: canRequestCorrection && <RequestOutcomeChangeForm {...formProps} kind="correction" />,
    destination: canRequestDestination && <RequestOutcomeChangeForm {...formProps} kind="destination_change" />,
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
            <Section title={`Confirmed${confirmation.by ? ` by ${confirmation.by.name}` : ''} · ${formatDateTime(confirmation.at)} BST`}>
              <dl className="mt-2 grid gap-3 sm:grid-cols-2">
                {details.map((row) => (
                  <div key={row.key}>
                    <dt className="text-xs text-gray-500">{row.label}</dt>
                    <dd className="mt-0.5 text-sm text-gray-900">{row.text}</dd>
                  </div>
                ))}
              </dl>
            </Section>
          )}
          {handedOut.length > 0 && (
            <Section title={`Handed out · ${peopleText(outcome.peopleServed)} in total`}>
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
            </Section>
          )}
          {lost.length > 0 && (
            <Section title="Lost food">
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
            </Section>
          )}
          {requestList.length > 0 && (
            <Section title="Change requests">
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
            </Section>
          )}
          {requestsError && (
            <p role="alert" className="mt-2 text-sm text-red-700">Couldn&apos;t load change requests: {requestsError}</p>
          )}
          {headline && (
            <div className="mt-4"><NoteBox tone={headline.tone} title={headline.title}>{headline.text}</NoteBox></div>
          )}
          <Notice>{notice}</Notice>
          {!openForm && buttonRows.map((row) => row.some((button) => button.show) && (
            <div key={row[0].form} className="mt-4 flex flex-wrap gap-3">
              {row.filter((button) => button.show).map((button) => (
                <button
                  key={button.form} type="button" onClick={open(button.form)}
                  className={button.primary ? PRIMARY_BUTTON : SECONDARY_BUTTON}
                >
                  {button.label}
                </button>
              ))}
            </div>
          ))}
          {openForm && forms[openForm]}
        </>
      )}
    </section>
  )
}
