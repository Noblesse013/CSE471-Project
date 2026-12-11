import { Link } from 'react-router-dom'
import { DashboardPage, SECONDARY_BUTTON } from '../components/Dashboard.jsx'

// A page whose feature is planned but not built yet. It says so in plain words and shows no
// made-up numbers. `points` describes what the page will do when it is built.
export default function ComingSoonPage({ eyebrow, title, summary, points = [], backTo, backLabel }) {
  return (
    <DashboardPage eyebrow={eyebrow} title={title}>
      <section className="mt-8 max-w-2xl rounded-2xl border border-gray-200 bg-white p-6 shadow-sm">
        <span className="inline-flex items-center rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-900">
          Coming in Module 3
        </span>
        <p className="mt-4 text-base text-gray-800">{summary}</p>
        {points.length > 0 && (
          <>
            <p className="mt-5 text-sm font-semibold text-gray-900">What this page will show</p>
            <ul className="mt-2 space-y-2">
              {points.map((point) => (
                <li key={point} className="flex gap-2 text-sm text-gray-700">
                  <span aria-hidden="true" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-600" />
                  {point}
                </li>
              ))}
            </ul>
          </>
        )}
        {backTo && <Link to={backTo} className={`mt-6 inline-block ${SECONDARY_BUTTON}`}>{backLabel}</Link>}
      </section>
    </DashboardPage>
  )
}
