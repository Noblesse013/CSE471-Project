import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  DashboardPage, ListPanel, PanelEmpty, PanelError, PanelNote, PRIMARY_BUTTON, StatTiles,
} from '../components/Dashboard.jsx'
import { api } from '../lib/api.js'
import { impactTiles, latestBusyMonth, monthColumns, monthLabel, monthText } from '../lib/donorImpact.js'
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
              <MonthChart months={impact.months} amount={amount} />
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

const deliveriesText = (n) => `${n} ${n === 1 ? 'delivery' : 'deliveries'}`

// Deliveries per month as columns, oldest on the left. Pointing at or clicking a column shows that
// month below the chart; the latest month with deliveries is shown first.
function MonthChart({ months, amount }) {
  const columns = monthColumns(months)
  const [picked, setPicked] = useState(null)
  const selected = columns.find((c) => c.month === picked) || columns.find((c) => c.month === latestBusyMonth(columns))
  const most = Math.max(0, ...columns.map((c) => c.deliveries))

  return (
    <div className="px-5 pb-5 pt-6">
      <div className="flex gap-3">
        <div className="flex h-40 w-6 flex-col justify-between text-right text-[11px] leading-none text-gray-400" aria-hidden="true">
          <span className="-mt-1.5">{most}</span>
          <span className="-mb-1">0</span>
        </div>
        <div className="relative h-40 flex-1">
          <div className="absolute inset-x-0 top-0 border-t border-dashed border-gray-200" aria-hidden="true" />
          <div className="absolute inset-x-0 bottom-0 border-t border-gray-300" aria-hidden="true" />
          <div className="relative flex h-full items-end gap-1.5" role="group" aria-label="Deliveries per month">
            {columns.map((column) => {
              const isSelected = column === selected
              return (
                <button
                  key={column.month}
                  type="button"
                  onClick={() => setPicked(column.month)}
                  onMouseEnter={() => setPicked(column.month)}
                  onFocus={() => setPicked(column.month)}
                  aria-pressed={isSelected}
                  aria-label={`${monthLabel(column.month)}: ${column.deliveries ? monthText(column, amount) : 'no deliveries'}`}
                  className="group relative flex h-full flex-1 items-end justify-center rounded-md focus:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
                >
                  {column.deliveries > 0 ? (
                    <span
                      className={`w-full max-w-10 rounded-t ${isSelected ? 'bg-emerald-700' : 'bg-emerald-300 group-hover:bg-emerald-400'}`}
                      style={{ height: `${column.height}%` }}
                    />
                  ) : (
                    <span className="mb-px h-1 w-full max-w-10 rounded-full bg-gray-200" />
                  )}
                </button>
              )
            })}
          </div>
        </div>
      </div>

      <div className="ml-9 mt-2 flex gap-1.5" aria-hidden="true">
        {columns.map((column) => (
          <div key={column.month} className="flex-1 text-center leading-tight">
            <p className={`text-xs ${column === selected ? 'font-semibold text-gray-900' : 'text-gray-500'}`}>{column.short}</p>
            <p className="text-[10px] text-gray-400">{column.year || '\u00a0'}</p>
          </div>
        ))}
      </div>

      {selected && (
        <div className="mt-4 rounded-lg border border-emerald-100 bg-emerald-50 px-4 py-3" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <p className="text-sm font-semibold text-gray-900">{monthLabel(selected.month)}</p>
            <p className="text-sm text-gray-700">{selected.deliveries ? deliveriesText(selected.deliveries) : 'No deliveries'}</p>
          </div>
          {selected.totals.length > 0 && (
            <div className="mt-2 flex flex-wrap gap-2">
              {selected.totals.map((total) => (
                <span key={total.unit} className="rounded-full bg-white px-2.5 py-1 text-xs font-medium text-emerald-800 ring-1 ring-emerald-200">
                  {amount(total.delivered, total.unit)}
                </span>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
