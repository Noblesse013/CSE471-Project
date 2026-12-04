import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import LoadError from '../components/LoadError.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES } from '../lib/providers.js'
import { COORDINATOR_TYPES } from '../lib/roles.js'
import { QUEUE_STATUSES, QUEUE_TYPES } from '../lib/verification.js'

const COORDINATOR_LABELS = Object.fromEntries(COORDINATOR_TYPES.map((t) => [t.value, t.label]))

// What kind of account a queue row is: "Vendor · Caterer" or "Coordinator · Orphanage".
function typeLabel(row) {
  return row.kind === 'vendor'
    ? `Vendor · ${CATEGORY_LABELS[row.category] || row.category}`
    : `Coordinator · ${COORDINATOR_LABELS[row.coordinatorType] || row.coordinatorType || '—'}`
}

// /dashboard/admin (#20): vendors and coordinators waiting for verification, oldest first.
export default function AdminDashboardPage() {
  const { user } = useAuth()
  const location = useLocation()
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('pending')
  const [rows, setRows] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const notice = location.state && location.state.notice

  // A new filter shows "Loading…" until its list arrives.
  function changeFilter(set, current, value) {
    if (value === current) return // already showing it
    setRows(null)
    setError(null)
    set(value)
  }

  useEffect(() => {
    let active = true
    api(`/api/admin/credentials?type=${type}&status=${status}`).then(
      ({ data }) => active && setRows(data),
      (loadError) => active && setError(loadError),
    )
    return () => { active = false }
  }, [type, status, version])

  // Try again after a failed load (fetched fresh from the server, nothing is kept between visits).
  function retry() {
    setRows(null)
    setError(null)
    setVersion((v) => v + 1)
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-12">
      <p className="text-sm text-gray-500">Admin dashboard</p>
      <h1 className="text-2xl font-semibold text-gray-900">Hello, {user.name}</h1>
      {notice && <p role="status" className="mt-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      <section className="mt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">Verification queue</h2>
            <p className="text-sm text-gray-600">Check each account&apos;s documents, then approve or reject it.</p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div role="group" aria-label="Show" className="inline-flex rounded-md border border-gray-300 bg-white p-0.5">
              {QUEUE_TYPES.map((t) => (
                <button
                  key={t.value}
                  type="button"
                  aria-pressed={type === t.value}
                  onClick={() => changeFilter(setType, type, t.value)}
                  className={`rounded px-3 py-1.5 text-sm ${type === t.value ? 'bg-emerald-700 text-white' : 'text-gray-700 hover:bg-gray-50'}`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            <label className="text-sm text-gray-700">
              <span className="sr-only">Status</span>
              <select
                value={status}
                onChange={(e) => changeFilter(setStatus, status, e.target.value)}
                className="rounded-md border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100"
              >
                {QUEUE_STATUSES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
              </select>
            </label>
          </div>
        </div>

        {error && <div className="mt-4"><LoadError error={error} onRetry={retry} what="the queue" /></div>}
        {!rows && !error && <p className="mt-4 text-gray-500">Loading…</p>}
        {rows && rows.length === 0 && (
          <p className="mt-4 rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-gray-600">
            {status === 'pending' ? 'Nobody is waiting for review. 🎉' : 'Nobody here.'}
          </p>
        )}
        {rows && rows.length > 0 && (
          <div className="mt-4 overflow-x-auto rounded-xl border border-gray-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-gray-50 text-gray-600">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Name</th>
                  <th scope="col" className="px-4 py-3 font-medium">Type</th>
                  <th scope="col" className="px-4 py-3 font-medium">Submitted</th>
                  <th scope="col" className="px-4 py-3 font-medium">Status</th>
                  <th scope="col" className="px-4 py-3"><span className="sr-only">Open</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-gray-100">
                {rows.map((row) => {
                  const badge = CREDENTIAL_STYLES[row.status] || CREDENTIAL_STYLES.not_submitted
                  return (
                    <tr key={row.id}>
                      <td className="px-4 py-3">
                        <span className="block font-medium text-gray-900">{row.name}</span>
                        <span className="text-gray-500">{row.email}</span>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{typeLabel(row)}</td>
                      <td className="px-4 py-3 text-gray-700">
                        {row.submittedAt ? formatDhaka(row.submittedAt, { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                      </td>
                      <td className="px-4 py-3">
                        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}>{badge.label}</span>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link to={`/admin/review/${row.id}`} className="font-medium text-emerald-700 hover:underline">
                          {row.status === 'pending' ? 'Review' : 'View'}
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </main>
  )
}
