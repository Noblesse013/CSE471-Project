import { Link } from 'react-router-dom'
import { formatTaka } from '../lib/events.js'
import { eventKpis } from '../lib/eventInsights.js'
import { AnimatedNumber } from './Motion.jsx'

const ALERT_STYLES = {
  red: 'border-red-300 bg-red-50 text-red-900',
  amber: 'border-amber-300 bg-amber-50 text-amber-950',
}

export function EventKpis({ event, spent = null, spentLoaded = true, foodPlan = null }) {
  const kpis = eventKpis(event, { spent, foodPlan })
  const hasMenu = event.menu.length > 0
  const budgetHint = kpis.budget.known
    ? `${formatTaka(kpis.budget.spent)} of ${formatTaka(kpis.budget.budget)} spent`
    : spentLoaded ? 'Spending unavailable' : 'Loading spending…'
  const foodHint = kpis.food.known
    ? `Needed for ${kpis.food.headcount} guests: ${formatTaka(kpis.food.neededCost)}`
    : hasMenu ? (foodPlan === undefined ? 'Loading food plan…' : 'Food plan unavailable') : 'Add dishes to plan food'

  const tiles = [
    {
      key: 'rsvp-rate',
      label: 'RSVP rate',
      value: `${kpis.rsvp.percent}%`,
      hint: `${kpis.rsvp.answered} of ${kpis.rsvp.expected} guests replied`,
      tone: 'text-gray-900',
    },
    {
      key: 'guests-confirmed',
      label: 'Guests confirmed',
      value: kpis.confirmed.attending,
      hint: `${kpis.confirmed.maybe} maybe · ${kpis.confirmed.awaitingReply} no reply yet`,
      tone: 'text-gray-900',
    },
    {
      key: 'budget-used',
      label: 'Budget used',
      value: kpis.budget.percent === null ? '—' : `${kpis.budget.percent}%`,
      hint: budgetHint,
      tone: kpis.budget.over ? 'text-red-700' : 'text-gray-900',
    },
    {
      key: 'food-plan',
      label: 'Food planned vs needed',
      value: kpis.food.known ? formatTaka(kpis.food.plannedCost) : '—',
      hint: foodHint,
      tone: kpis.food.known && kpis.food.needsUpdate ? 'text-amber-700' : 'text-gray-900',
    },
  ]

  return (
    <section aria-labelledby="kpi-heading" className="mt-8">
      <h2 id="kpi-heading" className="text-lg font-semibold text-gray-900">Event at a glance</h2>
      <dl className="stagger mt-3 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {tiles.map((tile) => (
          <div key={tile.key} className="card px-5 py-4">
            <dt className="text-sm text-gray-600">{tile.label}</dt>
            <dd className={`mt-1 font-serif text-3xl font-bold ${tile.tone}`}><AnimatedNumber value={tile.value} /></dd>
            <dd className="text-xs text-gray-500">{tile.hint}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

export function EventAlerts({ alerts = [] }) {
  if (alerts.length === 0) return null
  return (
    <section aria-labelledby="alerts-heading" className="mt-6">
      <h2 id="alerts-heading" className="text-lg font-semibold text-gray-900">Alerts</h2>
      <ul className="stagger mt-3 space-y-3">
        {alerts.map((alert) => (
          <li
            key={alert.key}
            role="alert"
            className={`rounded-xl border px-4 py-3 text-sm ${ALERT_STYLES[alert.tone] || ALERT_STYLES.amber}`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-semibold">{alert.title}</p>
              {alert.eventTitle && (
                <Link to={`/events/${alert.eventId}`} className="font-medium underline">
                  {alert.eventTitle}
                </Link>
              )}
            </div>
            <p className="mt-1">{alert.detail}</p>
          </li>
        ))}
      </ul>
    </section>
  )
}
