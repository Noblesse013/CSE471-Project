import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Figure, FoodOutcomes, Table } from '../components/ReportParts.jsx'
import { api, apiDownload } from '../lib/api.js'
import { formatDhaka, formatTaka } from '../lib/events.js'
import { UPGRADE_PATH, needsUpgrade } from '../lib/plans.js'
import { quantitiesText } from '../lib/reports.js'

// /reports (#100, Enterprise): one report across all the host's events. Money adds up across
// events; food stays split into orphanage acceptance and street distribution.
export default function ConsolidatedReportPage() {
  const [report, setReport] = useState(null)
  const [loadError, setLoadError] = useState(null)
  const [downloading, setDownloading] = useState(false)
  const [downloadError, setDownloadError] = useState(null)

  useEffect(() => {
    let active = true
    api('/api/events/reports/consolidated').then(
      ({ data }) => { if (active) setReport(data) },
      (error) => { if (active) setLoadError(error) },
    )
    return () => { active = false }
  }, [])

  async function download() {
    setDownloading(true)
    setDownloadError(null)
    try {
      await apiDownload('/api/events/reports/consolidated?format=csv', 'consolidated-event-report.csv')
    } catch (error) {
      setDownloadError(error)
    } finally {
      setDownloading(false)
    }
  }

  const back = <Link to="/dashboard/host" className="text-sm text-emerald-700 hover:underline">← My events</Link>
  if (loadError) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-10">
        {back}
        <h1 className="mt-2 text-2xl font-semibold text-gray-900">All my events</h1>
        <p role="alert" className="mt-4 text-gray-700">
          {loadError.message}
          {needsUpgrade(loadError) && <> <Link to={UPGRADE_PATH} className="font-medium text-emerald-700 underline">See plans</Link></>}
        </p>
        <p className="mt-2 text-sm text-gray-600">Each event still has its own report on its page.</p>
      </main>
    )
  }
  if (!report) return <main className="mx-auto max-w-5xl px-4 py-10 text-gray-500">Loading the report…</main>

  const { totals } = report
  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      {back}
      <header className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold text-gray-900">All my events</h1>
          <p className="mt-1 text-sm text-gray-600">{report.events.length} {report.events.length === 1 ? 'event' : 'events'} · {report.access.plan} plan</p>
        </div>
        <button
          type="button" onClick={download} disabled={downloading}
          className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:opacity-60"
        >
          {downloading ? 'Preparing…' : 'Download (CSV)'}
        </button>
      </header>
      {downloadError && <p role="alert" className="mt-3 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{downloadError.message}</p>}

      <section aria-labelledby="totals-heading" className="mt-8">
        <h2 id="totals-heading" className="text-lg font-semibold text-gray-900">Money, all events</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
          <Figure label="Budgets" value={formatTaka(totals.budget)} />
          <Figure label="Spent" value={formatTaka(totals.spent)} />
          <Figure label="Contributions received" value={formatTaka(totals.confirmedContributions)} note={`Open pledges ${formatTaka(totals.openPledges)}, not counted`} />
          <Figure label="Net cost" value={formatTaka(totals.netCost)} note={`${formatTaka(totals.outstanding)} still to settle`} />
        </div>
        <Table
          head={['Event', 'Date', 'Spent', 'Received', 'Net cost', 'To settle', 'Orphanage accepted', 'Street distributed']}
          rows={report.events.map((e) => [
            <Link key="t" to={`/events/${e._id}/report`} className="text-emerald-700 hover:underline">{e.title}</Link>,
            formatDhaka(e.eventDate, { dateStyle: 'medium' }),
            formatTaka(e.spent), formatTaka(e.confirmedContributions), formatTaka(e.netCost), formatTaka(e.outstanding),
            quantitiesText(e.orphanageAccepted), quantitiesText(e.streetDistributed),
          ])}
          empty="You have no events yet."
          numeric={[2, 3, 4, 5]}
        />
      </section>

      <FoodOutcomes food={report.food} />
    </main>
  )
}
