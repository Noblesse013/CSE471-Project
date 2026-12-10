import { formatDhaka } from '../lib/events.js'
import { ACCEPTANCE_LABELS, OUTCOME_LABELS, quantitiesText } from '../lib/reports.js'

// Pieces of the event reports (#100), shared by one event's report and the consolidated one.

// Orphanage acceptance and street distribution, never added together.
export function FoodOutcomes({ food, detailed = false }) {
  return (
    <section aria-labelledby="food-heading" className="mt-10">
      <h2 id="food-heading" className="text-lg font-semibold text-gray-900">Food outcomes</h2>
      <p className="text-sm text-gray-600">Leftover food offered: {quantitiesText(food.offered)}</p>
      <div className="mt-3 grid gap-4 md:grid-cols-2">
        <article className="rounded-xl border border-sky-200 bg-white p-4">
          <h3 className="font-semibold text-sky-900">Orphanage acceptance</h3>
          <dl className="mt-2 space-y-1 text-sm">
            <Row label="Deliveries" value={food.orphanage.deliveries} />
            <Row label="Received" value={quantitiesText(food.orphanage.received)} />
            <Row label="Accepted" value={quantitiesText(food.orphanage.accepted)} strong />
            <Row label="Disputed" value={quantitiesText(food.orphanage.disputed)} />
            <Row label="Awaiting confirmation" value={quantitiesText(food.orphanage.awaitingConfirmation)} />
          </dl>
        </article>
        <article className="rounded-xl border border-amber-200 bg-white p-4">
          <h3 className="font-semibold text-amber-900">Street distribution</h3>
          <dl className="mt-2 space-y-1 text-sm">
            <Row label="Deliveries" value={food.street.deliveries} />
            <Row label="Distributed" value={quantitiesText(food.street.distributed)} strong />
            <Row label="Disputed" value={quantitiesText(food.street.disputed)} />
          </dl>
          <p className="mt-2 text-xs text-gray-500">Totals only: no recipient names or photos.</p>
        </article>
      </div>
      <p className="mt-3 text-sm text-gray-600">
        Pickups in progress: {food.inProgress.pickups} ({quantitiesText(food.inProgress.quantity)}) · cancelled: {food.cancelledPickups}
        {food.unclassified.deliveries > 0 && ` · delivered where the destination type isn't known: ${quantitiesText(food.unclassified.received)}`}
      </p>
      {detailed && food.deliveries && (
        <>
          <h3 className="mt-6 font-medium text-gray-900">Every delivery</h3>
          <Table
            head={['Food', 'Quantity', 'Outcome', 'Acceptance', 'Delivered']}
            rows={food.deliveries.map((d) => [d.food, `${d.quantity} ${d.unit.replace('_', ' ')}`, OUTCOME_LABELS[d.outcome] || d.outcome, ACCEPTANCE_LABELS[d.acceptance] || d.acceptance, d.deliveredAt ? formatDhaka(d.deliveredAt, { dateStyle: 'medium', timeStyle: 'short' }) : '—'])}
            empty="No food delivered yet."
          />
        </>
      )}
    </section>
  )
}

export function Figure({ label, value, note, warn = false }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4">
      <p className="text-xs text-gray-500">{label}</p>
      <p className="mt-1 text-xl font-semibold text-gray-900">{value}</p>
      {note && <p className={`text-xs ${warn ? 'font-medium text-red-700' : 'text-gray-500'}`}>{note}</p>}
    </div>
  )
}

export function Row({ label, value, strong = false }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-gray-600">{label}</dt>
      <dd className={strong ? 'font-semibold text-gray-900' : 'text-gray-900'}>{value}</dd>
    </div>
  )
}

export function Table({ head, rows, empty, numeric = [] }) {
  if (rows.length === 0) return <p className="mt-2 text-sm text-gray-500">{empty}</p>
  const align = (i) => (numeric.includes(i) ? 'text-right' : 'text-left')
  return (
    <div className="mt-2 overflow-x-auto rounded-lg border border-gray-200 bg-white">
      <table className="w-full text-sm">
        <thead className="border-b border-gray-200 bg-gray-50 text-xs text-gray-600">
          <tr>{head.map((h, i) => <th key={h} scope="col" className={`px-3 py-2 font-medium ${align(i)}`}>{h}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-gray-100">
          {rows.map((row, r) => (
            <tr key={r}>{row.map((value, i) => <td key={i} className={`px-3 py-2 text-gray-800 ${align(i)}`}>{value}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
