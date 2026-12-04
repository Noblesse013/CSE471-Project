import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import LoadError from '../components/LoadError.jsx'
import { api } from '../lib/api.js'
import { useMyProvider } from '../lib/myProvider.js'
import { packageGuestsLabel, packagePriceLabel } from '../lib/providers.js'

// /vendor/packages: the vendor's own packages (#17), active and inactive, with a switch for each.
// Switching one off hides it from hosts but keeps it, so it can be switched back on later.
export default function MyPackagesPage() {
  const location = useLocation()
  const { provider, setProvider, missing, error, reload } = useMyProvider()
  const [busyId, setBusyId] = useState(null)
  const [rowErrors, setRowErrors] = useState({})
  const notice = location.state && location.state.notice

  async function setActive(pkg, isActive) {
    setBusyId(pkg._id)
    setRowErrors((current) => ({ ...current, [pkg._id]: undefined }))
    try {
      const { data } = await api(`/api/providers/${provider._id}/packages/${pkg._id}`, { method: 'PUT', body: { isActive } })
      setProvider((current) => ({ ...current, packages: current.packages.map((p) => (p._id === data._id ? data : p)) }))
    } catch (saveError) {
      // e.g. an older package that needs editing before it can go live again.
      setRowErrors((current) => ({ ...current, [pkg._id]: saveError.message }))
    } finally {
      setBusyId(null)
    }
  }

  const back = <Link to="/dashboard/vendor" className="text-sm text-emerald-700 hover:underline">← Dashboard</Link>

  if (missing) return <Navigate to="/vendor/profile/new" replace />
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        {back}
        <div className="mt-4"><LoadError error={error} onRetry={reload} what="your profile" /></div>
      </main>
    )
  }
  if (!provider) return <main className="mx-auto max-w-3xl px-4 py-10 text-gray-500">Loading…</main>

  const approved = provider.credential.status === 'approved'
  // Active first, then by name.
  const packages = [...provider.packages].sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.name.localeCompare(b.name))

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      {back}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold text-gray-900">My packages</h1>
        <Link to="/vendor/packages/new" className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800">
          New package
        </Link>
      </div>
      <p className="mt-1 text-sm text-gray-600">
        Hosts see your <strong>active</strong> packages.
        {!approved && ' They will see them once an admin approves your documents.'}
      </p>
      {notice && <p role="status" className="mt-4 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}

      {packages.length === 0 ? (
        <div className="mt-6 rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center">
          <p className="text-gray-700">You have no packages yet.</p>
          <p className="mt-1 text-sm text-gray-500">A package is a ready-made offer, like “Wedding Gold: 200 guests, biryani + dessert”.</p>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {packages.map((pkg) => (
            <li key={pkg._id} className={`rounded-xl border bg-white p-5 shadow-sm ${pkg.isActive ? 'border-gray-200' : 'border-gray-200 opacity-75'}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold text-gray-900">{pkg.name}</h2>
                  <p className="text-sm text-gray-700">
                    <span className="font-medium text-emerald-800">{packagePriceLabel(pkg)}</span> · {packageGuestsLabel(pkg)}
                  </p>
                </div>
                <label className="flex cursor-pointer items-center gap-2 text-sm">
                  <span className={pkg.isActive ? 'text-emerald-800' : 'text-gray-500'}>{pkg.isActive ? 'Active' : 'Inactive'}</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={pkg.isActive}
                    aria-label={`${pkg.name} is ${pkg.isActive ? 'active' : 'inactive'}`}
                    disabled={busyId === pkg._id}
                    onClick={() => setActive(pkg, !pkg.isActive)}
                    className={`relative h-6 w-11 rounded-full transition disabled:opacity-60 ${pkg.isActive ? 'bg-emerald-600' : 'bg-gray-300'}`}
                  >
                    <span className={`absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition ${pkg.isActive ? 'translate-x-5' : ''}`} />
                  </button>
                </label>
              </div>
              {pkg.inclusions.length > 0 && (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Included">
                  {pkg.inclusions.map((item) => (
                    <li key={item} className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700">{item}</li>
                  ))}
                </ul>
              )}
              {rowErrors[pkg._id] && <p role="alert" className="mt-3 text-sm text-red-600">{rowErrors[pkg._id]}</p>}
              <div className="mt-4">
                <Link to={`/vendor/packages/${pkg._id}/edit`} className="text-sm font-medium text-emerald-700 hover:underline">Edit</Link>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
