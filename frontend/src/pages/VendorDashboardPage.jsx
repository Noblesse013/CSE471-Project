import { useEffect } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import HiddenProfileBanner from '../components/HiddenProfileBanner.jsx'
import LoadError from '../components/LoadError.jsx'
import { useMyProvider } from '../lib/myProvider.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES, MAX_PHOTOS } from '../lib/providers.js'

// /dashboard/vendor, where login sends vendors. A vendor without a profile goes straight to the
// create page (their first login); otherwise this shows their profile at a glance.
export default function VendorDashboardPage() {
  const { user } = useAuth()
  const location = useLocation()
  const { provider, missing, error, reload } = useMyProvider()
  const notice = location.state && location.state.notice

  // Coming back to the tab loads the profile again, so an admin's decision (#21) shows without a reload.
  useEffect(() => {
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])

  if (missing) return <Navigate to="/vendor/profile/new" replace />
  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-12">
        <LoadError error={error} onRetry={reload} what="your profile" />
      </main>
    )
  }
  if (!provider) return <main className="mx-auto max-w-3xl px-4 py-12 text-gray-500">Loading…</main>

  // The banner and badge follow the profile's own status (fresh from the server), not the login's copy.
  const credential = CREDENTIAL_STYLES[provider.credential && provider.credential.status] || CREDENTIAL_STYLES.not_submitted
  const packages = provider.packages || []

  return (
    <main className="mx-auto max-w-3xl px-4 py-12">
      <p className="text-sm text-gray-500">Vendor dashboard</p>
      <h1 className="text-2xl font-semibold text-gray-900">Hello, {user.name}</h1>

      {notice && <p role="status" className="mt-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      <div className="mt-6 empty:hidden"><HiddenProfileBanner provider={provider} /></div>

      <section className="mt-6 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-gray-900">{provider.name}</h2>
            <p className="text-sm text-gray-600">{CATEGORY_LABELS[provider.category] || provider.category}</p>
          </div>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${credential.className}`}>{credential.label}</span>
        </div>
        <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
          <div><dt className="text-gray-500">Contact</dt><dd className="text-gray-900">{provider.email}{provider.phone && ` · ${provider.phone}`}</dd></div>
          <div><dt className="text-gray-500">Location</dt><dd className="text-gray-900">{(provider.location && provider.location.address) || 'Not set'}</dd></div>
          <div><dt className="text-gray-500">Photos</dt><dd className="text-gray-900">{(provider.photos || []).length} of {MAX_PHOTOS}</dd></div>
          <div><dt className="text-gray-500">Packages</dt><dd className="text-gray-900">{packages.filter((p) => p.isActive).length} active of {packages.length}</dd></div>
        </dl>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/vendor/profile/edit" className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800">
            Edit profile
          </Link>
                    <Link to="/vendor/packages" className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
            My packages
          </Link>
          <Link to="/vendor/documents" className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
            Business documents
          </Link>
          <Link to="/vendor/availability" className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
            Availability calendar
          </Link>
          <Link to={`/providers/${provider._id}`} className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
            View public profile
          </Link>
        </div>
      </section>
    </main>
  )
}
