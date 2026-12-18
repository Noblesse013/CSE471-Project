import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import {
  DashboardPage, ListPanel, PanelEmpty, PanelError, PanelNote, PRIMARY_BUTTON, SECONDARY_BUTTON,
} from '../components/Dashboard.jsx'
import { api } from '../lib/api.js'
import { formatQuantity, unitLabel, useFoodUnits } from '../lib/food.js'
import {
  HISTORY_KINDS, historyProblem, historyQuery, historyRows, historyStatusLabel, historySummary, outcomePath,
} from '../lib/foodHistory.js'

const LABEL = 'block text-sm font-medium text-gray-800'
const INPUT = 'mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm focus:border-emerald-700 focus:outline-none focus:ring-1 focus:ring-emerald-700'
const EMPTY_FORM = { q: '', from: '', to: '', kind: '' }
const STATUS_TONES = {
  awaiting: 'bg-amber-50 text-amber-800',
  in_progress: 'bg-blue-50 text-blue-800',
  complete: 'bg-emerald-50 text-emerald-800',
}
const CATEGORY_LABELS = { orphanage: 'Orphanage', street: 'Street' }

// #99 Food history (Round 5): every delivered pickup this user may see, with what was accepted,
// handed out, wasted and what remains. The server decides the scope; this page only shapes the
// query and the table. Search is a literal food name, dates are Dhaka days, and the totals never
// add different units together.
export default function FoodHistoryPage() {
  const { user } = useAuth()
  const { units } = useFoodUnits()
  const [draft, setDraft] = useState(EMPTY_FORM)
  const [filters, setFilters] = useState(EMPTY_FORM)
  const [page, setPage] = useState(1)
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [formError, setFormError] = useState('')

  useEffect(() => {
    let active = true
    api(`/api/food-history${historyQuery(filters, page)}`).then(
      ({ data: pageData }) => {
        if (!active) return
        setData(pageData)
        setError('')
      },
      (failed) => { if (active) setError(failed.message) },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [filters, page])

  const amount = (value, unit) => formatQuantity(value, unit, units)
  const rows = historyRows((data && data.records) || [])
  const summary = historySummary(data)
  const totals = (data && data.totals) || []

  const subtitle = user && user.role === 'coordinator'
    ? 'Food your organization received, with what was accepted, handed out, thrown away and what remains.'
    : user && user.role === 'admin'
      ? 'Every delivered food record, with what was accepted, handed out, thrown away and what remains.'
      : 'Your donated food, with what was accepted, handed out, thrown away and what remains.'

  const change = (field) => (event) => {
    setFormError('')
    setDraft((current) => ({ ...current, [field]: event.target.value }))
  }

  const search = (event) => {
    event.preventDefault()
    const problem = historyProblem(draft)
    if (problem) return setFormError(problem)
    setFormError('')
    setLoading(true)
    setFilters({ ...draft })
    setPage(1)
  }

  const clear = () => {
    setFormError('')
    setDraft(EMPTY_FORM)
    setLoading(true)
    setFilters(EMPTY_FORM)
    setPage(1)
  }

  const goToPage = (next) => {
    setLoading(true)
    setPage(next)
  }

  return (
    <DashboardPage eyebrow="Food outcomes" title="History" subtitle={subtitle}>
      <section className="mt-8 rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
        <form onSubmit={search} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
          <label className={`${LABEL} lg:col-span-2`}>
            Food name
            <input type="search" value={draft.q} onChange={change('q')} maxLength={120} placeholder="e.g. biryani" className={INPUT} />
          </label>
          <label className={LABEL}>
            From
            <input type="date" value={draft.from} onChange={change('from')} className={INPUT} />
          </label>
          <label className={LABEL}>
            To
            <input type="date" value={draft.to} onChange={change('to')} className={INPUT} />
          </label>
          <label className={LABEL}>
            Filter
            <select value={draft.kind} onChange={change('kind')} className={INPUT}>
              {HISTORY_KINDS.map((kind) => (
                <option key={kind.value} value={kind.value}>{kind.label}</option>
              ))}
            </select>
          </label>
          {formError && (
            <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700 sm:col-span-2 lg:col-span-5">{formError}</p>
          )}
          <div className="flex flex-wrap items-center gap-3 sm:col-span-2 lg:col-span-5">
            <button type="submit" disabled={loading} className={PRIMARY_BUTTON}>Search</button>
            <button type="button" onClick={clear} className={SECONDARY_BUTTON}>Clear</button>
          </div>
        </form>
      </section>

      {totals.length > 0 && (
        <dl className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {totals.map((total) => (
            <div key={total.unit} className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
              <dt className="text-xs text-gray-500">
                {total.records} {total.records === 1 ? 'delivery' : 'deliveries'} · {unitLabel(total.unit, units)}
              </dt>
              <dd className="mt-1 text-xl font-semibold text-gray-900">{amount(total.delivered, total.unit)} delivered</dd>
              <dd className="text-sm text-gray-600">
                {amount(total.accepted, total.unit)} accepted · {amount(total.distributed, total.unit)} handed out
              </dd>
              <dd className="text-sm text-gray-600">{amount(total.wasted, total.unit)} thrown away</dd>
            </div>
          ))}
        </dl>
      )}

      <ListPanel title="Deliveries" shown={data ? data.total : null}>
        {loading && !data && <PanelNote>Loading…</PanelNote>}
        {error && <PanelError what="the food history" error={error} onRetry={() => { setLoading(true); setFilters({ ...filters }) }} />}
        {!error && data && rows.length === 0 && (
          <PanelEmpty title="No deliveries match">
            Food appears here after a pickup is delivered. Try a wider date range or clear the search.
          </PanelEmpty>
        )}
        {!error && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead>
                <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500">
                  <th className="px-5 py-2">Day</th>
                  <th className="px-3 py-2">Food</th>
                  <th className="px-3 py-2">Donor</th>
                  <th className="px-3 py-2">Received by</th>
                  <th className="px-3 py-2 text-right">Delivered</th>
                  <th className="px-3 py-2 text-right">Accepted</th>
                  <th className="px-3 py-2 text-right">Handed out</th>
                  <th className="px-3 py-2 text-right">Wasted</th>
                  <th className="px-3 py-2 text-right">Remaining</th>
                  <th className="px-5 py-2">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="whitespace-nowrap px-5 py-3 text-gray-700">{row.date}</td>
                    <td className="px-3 py-3">
                      {outcomePath(row.pickup) ? (
                        <Link to={outcomePath(row.pickup)} className="font-medium text-emerald-700 hover:underline">{row.foodName}</Link>
                      ) : (
                        <p className="font-medium text-gray-900">{row.foodName}</p>
                      )}
                      <p className="text-xs text-gray-500">{CATEGORY_LABELS[row.category] || row.category}</p>
                    </td>
                    <td className="px-3 py-3 text-gray-700">{row.donor || '—'}</td>
                    <td className="px-3 py-3 text-gray-700">{row.receiver}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-gray-900">{amount(row.delivered, row.unit)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-gray-700">{amount(row.accepted, row.unit)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-gray-700">{amount(row.distributed, row.unit)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-gray-700">{amount(row.wasted, row.unit)}</td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-medium text-gray-900">{amount(row.remaining, row.unit)}</td>
                    <td className="whitespace-nowrap px-5 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${STATUS_TONES[row.status] || 'bg-gray-100 text-gray-700'}`}>
                        {historyStatusLabel(row.status)}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!error && data && data.pages > 1 && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-200 px-5 py-4">
            <button type="button" disabled={loading || page <= 1} onClick={() => goToPage(page - 1)} className={`${SECONDARY_BUTTON} disabled:opacity-50`}>
              Previous
            </button>
            <p className="text-sm text-gray-600">{summary}</p>
            <button type="button" disabled={loading || page >= data.pages} onClick={() => goToPage(page + 1)} className={`${SECONDARY_BUTTON} disabled:opacity-50`}>
              Next
            </button>
          </div>
        )}
      </ListPanel>
    </DashboardPage>
  )
}
