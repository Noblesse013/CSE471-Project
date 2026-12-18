import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { api, apiDownload } from '../lib/api.js'
import { formatDhaka, formatTaka } from '../lib/events.js'
import { UPGRADE_PATH, needsUpgrade } from '../lib/plans.js'
import { CONTRIBUTOR_TYPE_LABELS } from '../lib/reports.js'
import { Figure, FoodOutcomes, Table } from '../components/ReportParts.jsx'

// /events/:id/report (#100): the event's money and food outcomes.
//   Money: budget, what was spent, contributions that actually arrived (pledges are listed apart
//   and never counted), and who still owes whom.
//   Food: what the orphanage accepted and what was handed out on the street, always shown apart.
// The plan decides the level: Starter on screen, Plus can download it, Pro sees every line,
// Enterprise also gets one report for all their events (/reports).
export default function EventReportPage() {
  const { id } = useParams()
  const [report, setReport] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState(null)

  useEffect(() => {
    let active = true
    api(`/api/events/${id}/report`).then(
      ({ data }) => { if (active) setReport(data) },
      (error) => { if (active) setLoadError(error) },
    )
    return () => { active = false }
  }, [id])

  async function download() {
    setDownloading(true)
    setDownloadError(null)
    try {
      await apiDownload(`/api/events/${id}/report/download`, 'event-report.csv')
    } catch (error) {
      setDownloadError(error)
    } finally {
      setDownloading(false)
    }
  }

  const back = <Link to={`/events/${id}`} className="text-sm text-emerald-700 hover:underline">← Back to the event</Link>
  if (loadError) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        {back}
        <p role="alert" className="mt-4 text-gray-700">{loadError.code === 'EVENT_NOT_FOUND' ? 'Event not found.' : loadError.message}</p>
      </main>
    )
  }
  if (!report) return <main className="mx-auto max-w-5xl px-4 py-10 text-gray-500">Loading the report…</main>

  const { money, food, access } = report
  const detailed = access.level === 'detailed'

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      {back}
      <header className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">Report: {report.event.title}</h1>
          <p className="mt-1 text-sm text-gray-600">
            {formatDhaka(report.event.eventDate)} · {access.plan} plan, {detailed ? 'detailed' : 'summary'} report
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {access.canConsolidate && (
            <Link to="/reports" className="rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-800 hover:bg-gray-50">All my events</Link>
          )}
          {access.canDownload ? (
            <button
              type="button" onClick={download} disabled={downloading}
              className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
            >
              {downloading ? 'Preparing…' : 'Download (CSV)'}
            </button>
          ) : (
            <p className="text-sm text-gray-600">
              Downloads come with Plus. <Link to={UPGRADE_PATH} className="font-medium text-emerald-700 underline">See plans</Link>
            </p>
          )}
        </div>
      </header>
      {downloadError && (
        <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
          {downloadError.message}
          {needsUpgrade(downloadError) && <> <Link to={UPGRADE_PATH} className="font-medium underline">See plans</Link></>}
        </p>
      )}

      <section aria-labelledby="money-heading" className="mt-8">
        <h2 id="money-heading" className="text-lg font-semibold text-gray-900">Money</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Figure label="Budget" value={formatTaka(money.budget)} />
          <Figure label="Spent" value={formatTaka(money.spent)} note={money.overBudget ? 'Over budget' : `${formatTaka(money.remainingBudget)} left`} warn={money.overBudget} />
          <Figure label="Contributions received" value={formatTaka(money.contributions.confirmed.amount)} note={`${money.contributions.confirmed.count} confirmed`} />
          <Figure label="Net cost" value={formatTaka(money.netCost)} note="Spent minus contributions received" />
        </div>
        <p className="mt-2 text-sm text-gray-600">
          Open pledges: {money.contributions.openPledges.count} ({formatTaka(money.contributions.openPledges.amount)}), not counted until received.
          {money.contributions.confirmedInKind.count > 0 && ` In-kind gifts received: ${money.contributions.confirmedInKind.count} (about ${formatTaka(money.contributions.confirmedInKind.estimatedValue)}).`}
        </p>

        <div className="mt-6 grid gap-6 lg:grid-cols-2">
          <div>
            <h3 className="font-medium text-gray-900">Spent by category</h3>
            <Table
              head={['Category', 'Amount']}
              rows={Object.entries(money.byCategory).filter(([, amount]) => amount > 0).map(([category, amount]) => [category.charAt(0).toUpperCase() + category.slice(1), formatTaka(amount)])}
              empty="No expenses recorded."
              numeric={[1]}
            />
          </div>
          <div>
            <h3 className="font-medium text-gray-900">Outstanding balances</h3>
            <p className="text-sm text-gray-600">{money.outstanding > 0 ? `${formatTaka(money.outstanding)} still to settle between organizers.` : 'Everyone is settled.'}</p>
            <Table
              head={['Organizer', 'Paid', 'Share', 'Net']}
              rows={money.balances.map((b) => [b.member, formatTaka(b.paid), formatTaka(b.share), `${b.net > 0 ? 'gets back ' : b.net < 0 ? 'owes ' : ''}${formatTaka(Math.abs(b.net))}`])}
              empty="No organizers."
              numeric={[1, 2, 3]}
            />
            {money.settlements.length > 0 && (
              <ul className="mt-2 space-y-1 text-sm text-gray-800">
                {money.settlements.map((s) => <li key={`${s.from}-${s.to}`}>{s.from} pays {s.to} {formatTaka(s.amount)}</li>)}
              </ul>
            )}
          </div>
        </div>

        <h3 className="mt-6 font-medium text-gray-900">Contributors</h3>
        <p className="text-sm text-gray-600">Only contributions that arrived, each counted once.</p>
        <Table
          head={['Contributor', 'Type', 'Contributions', 'Received', 'In kind']}
          rows={money.contributors.map((c) => [c.name, CONTRIBUTOR_TYPE_LABELS[c.type] || c.type, c.contributions, c.receivedAmount ? formatTaka(c.receivedAmount) : '—', c.inKind.join(', ') || '—'])}
          empty="No contributions received yet."
          numeric={[2, 3]}
        />

        {detailed && (
          <>
            <h3 className="mt-6 font-medium text-gray-900">Every expense</h3>
            <Table
              head={['Expense', 'Category', 'Paid by', 'Split', 'Date', 'Amount']}
              rows={money.expenses.map((e) => [e.title, e.category, e.paidBy, e.splitType, formatDhaka(e.incurredOn, { dateStyle: 'medium' }), formatTaka(e.amount)])}
              empty="No expenses recorded."
              numeric={[5]}
            />
            <h3 className="mt-6 font-medium text-gray-900">Every contribution</h3>
            <Table
              head={['Contributor', 'Kind', 'Status', 'Pledged', 'Received']}
              rows={money.contributionLines.map((c) => [c.contributor, c.kind === 'in_kind' ? `In kind: ${c.item}` : c.kind, c.status, c.pledged === null ? '—' : formatTaka(c.pledged), c.received === null ? '—' : formatTaka(c.received)])}
              empty="No contributions recorded."
              numeric={[3, 4]}
            />
          </>
        )}
      </section>

      <FoodOutcomes food={food} detailed={detailed} />

      {!detailed && (
        <p className="mt-8 rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">
          Every expense, contribution and delivery line comes with the Pro plan. <Link to={UPGRADE_PATH} className="font-medium text-emerald-700 underline">See plans</Link>
        </p>
      )}
    </main>
  )
}
