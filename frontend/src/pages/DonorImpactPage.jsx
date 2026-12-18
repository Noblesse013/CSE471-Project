import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DashboardPage, ListPanel, PanelEmpty, PanelError, PanelNote, PRIMARY_BUTTON, StatTiles,
} from '../components/Dashboard.jsx'
import { api } from '../lib/api.js'
import { impactTiles, monthBar, monthLabel, monthText } from '../lib/donorImpact.js'
import { formatQuantity, useFoodUnits } from '../lib/food.js'
import { historyStatusLabel, outcomePath } from '../lib/foodHistory.js'
import { dayLabel, dhakaDay } from '../lib/foodOutcome.js'

const CATEGORY_LABELS = { orphanage: 'Orphanage', street: 'Street outreach' }
const STATUS_TONES = {
  awaiting: 'bg-amber-50 text-amber-800',
  in_progress: 'bg-blue-50 text-blue-800',
  complete: 'bg-emerald-50 text-emerald-800',
}

// /donor/impact: what the donor's shared food has done, from GET /api/impact/mine. Only their own
// delivered food is counted, amounts stay per unit, and an empty account shows zeros, not examples.
export default function DonorImpactPage() {
  const { units } = useFoodUnits()
  const [impact, setImpact] = useState(null)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    api('/api/impact/mine').then(
      ({ data }) => { if (active) { setImpact(data); setError('') } },
      (failed) => { if (active) setError(failed.message) },
    )
    return () => { active = false }
  }, [attempt])

  const amount = (value, unit) => formatQuantity(value, unit, units)
  const nothingYet = impact && impact.summary.deliveries === 0

  return (
    <DashboardPage
      eyebrow="Food Donor"
      title="My impact"
      subtitle="What your shared food has done, counted from your delivered pickups."
    >
      {error && (
        <div className="mt-8 rounded-xl border border-gray-200 bg-white shadow-sm">
          <PanelError what="your impact" error={error} onRetry={() => { setError(''); setAttempt((n) => n + 1) }} />
        </div>
      )}

      <StatTiles tiles={impactTiles(impact, amount)} />

      {nothingYet && (
        <section className="mt-8 rounded-xl border border-gray-200 bg-white shadow-sm">
          <PanelEmpty title="No delivered food yet">
            Your impact appears here once a pickup of your food is delivered.
          </PanelEmpty>
          <div className="pb-8 text-center">
            <Link to="/food/new" className={PRIMARY_BUTTON}>Post surplus food</Link>
          </div>
        </section>
      )}

      {impact && !nothingYet && (
        <>
          <div className="mt-8 grid items-start gap-6 lg:grid-cols-2">
            <ListPanel title="Month by month">
              <ul className="divide-y divide-gray-100">
                {impact.months.map((month) => (
                  <li key={month.month} className="px-5 py-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <p className="text-sm font-medium text-gray-900">{monthLabel(month.month)}</p>
                      <p className="text-xs text-gray-600">{monthText(month, amount)}</p>
                    </div>
                    <div className="mt-2 h-2 rounded-full bg-gray-100" aria-hidden="true">
                      <div className="h-2 rounded-full bg-emerald-600" style={{ width: `${monthBar(month, impact.months)}%` }} />
                    </div>
                  </li>
                ))}
              </ul>
            </ListPanel>

            <ListPanel title="What happened to it">
              <ul className="divide-y divide-gray-100">
                {impact.totals.map((total) => (
                  <li key={total.unit} className="px-5 py-3">
                    <p className="text-sm font-medium text-gray-900">
                      {amount(total.delivered, total.unit)} delivered
                      <span className="font-normal text-gray-500"> · {total.deliveries} {total.deliveries === 1 ? 'delivery' : 'deliveries'}</span>
                    </p>
                    <p className="mt-0.5 text-sm text-gray-600">
                      {amount(total.accepted, total.unit)} accepted · {amount(total.distributed, total.unit)} handed out · {amount(total.wasted, total.unit)} thrown away
                    </p>
                  </li>
                ))}
              </ul>
            </ListPanel>
          </div>

          <ListPanel title="Recent deliveries" shown={impact.recent.length}>
            <ul className="divide-y divide-gray-100">
              {impact.recent.map((row) => (
                <li key={row._id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
                  <div>
                    {outcomePath(row.pickup) ? (
                      <Link to={outcomePath(row.pickup)} className="text-sm font-medium text-emerald-700 hover:underline">{row.foodName}</Link>
                    ) : (
                      <p className="text-sm font-medium text-gray-900">{row.foodName}</p>
                    )}
                    <p className="text-xs text-gray-500">
                      {dayLabel(dhakaDay(row.deliveredAt))} · {row.receiver || 'Unknown receiver'} · {CATEGORY_LABELS[row.category] || row.category}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="text-sm font-semibold text-gray-900">{amount(row.delivered, row.unit)}</span>
                    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONES[row.status] || 'bg-gray-100 text-gray-700'}`}>
                      {historyStatusLabel(row.status)}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="border-t border-gray-200 px-5 py-3 text-sm">
              <Link to="/history" className="font-medium text-emerald-700 hover:underline">See all in History →</Link>
            </div>
          </ListPanel>
        </>
      )}

      {!impact && !error && <PanelNote>Loading…</PanelNote>}
    </DashboardPage>
  )
}
