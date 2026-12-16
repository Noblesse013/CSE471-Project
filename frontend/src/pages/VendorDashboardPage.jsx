import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelNote, PRIMARY_BUTTON, Row, RowActions, RowList, SECONDARY_BUTTON,
} from '../components/Dashboard.jsx'
import HiddenProfileBanner from '../components/HiddenProfileBanner.jsx'
import LoadError from '../components/LoadError.jsx'
import VendorCard from '../components/VendorCard.jsx'
import { vendorCardFromProfile, vendorChecklist } from '../lib/dashboards.js'
import { useMyProvider } from '../lib/myProvider.js'
import { CATEGORY_LABELS, packageGuestsLabel, packagePriceLabel } from '../lib/providers.js'

const FILTERS = [
  { value: 'all', label: 'All packages' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]

const COLUMNS = 'md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_8rem_7rem]'

// /dashboard/vendor, where login sends vendors. A vendor without a profile goes straight to the
// create page (their first login); otherwise this shows their profile at a glance and their packages.
export default function VendorDashboardPage() {
  const { user } = useAuth()
  const location = useLocation()
  const { provider, missing, error, reload } = useMyProvider()
  const notice = location.state && location.state.notice
  const [filter, setFilter] = useState('all')

  // Coming back to the tab loads the profile again, so an admin's decision (#21) shows without a reload.
  useEffect(() => {
    window.addEventListener('focus', reload)
    return () => window.removeEventListener('focus', reload)
  }, [reload])

  if (missing) return <Navigate to="/vendor/profile/new" replace />

  const heading = { eyebrow: 'Vendor dashboard', title: `Hello, ${user.name}` }
  if (error) {
    return <DashboardPage {...heading}><div className="mt-8"><LoadError error={error} onRetry={reload} what="your profile" /></div></DashboardPage>
  }
  if (!provider) return <DashboardPage {...heading}><p className="mt-8 text-gray-500">Loading…</p></DashboardPage>

  // The banner and tile follow the profile's own status (fresh from the server), not the login's copy.
  const status = (provider.credential && provider.credential.status) || 'not_submitted'
  const packages = provider.packages || []
  const active = packages.filter((p) => p.isActive).length
  const shown = packages.filter((p) => filter === 'all' || (filter === 'active') === Boolean(p.isActive))
  const subtitle = [provider.name, CATEGORY_LABELS[provider.category] || provider.category, provider.location && provider.location.address]
    .filter(Boolean).join(' · ')

  const steps = vendorChecklist(provider)
  const done = steps.filter((step) => step.done).length
  const live = status === 'approved' && provider.isActive !== false && active > 0

  return (
    <DashboardPage
      {...heading}
      subtitle={subtitle}
      actions={(
        <>
          <Link to="/vendor/profile/edit" className={PRIMARY_BUTTON}>Edit profile</Link>
          <Link to={`/providers/${provider._id}`} className={SECONDARY_BUTTON}>View public profile</Link>
        </>
      )}
    >
      <Notice>{notice}</Notice>
      <div className="mt-6 empty:hidden"><HiddenProfileBanner provider={provider} /></div>

      <div className="mt-8 grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <ProfileChecklist steps={steps} done={done} />
        <section aria-labelledby="preview-title">
          <h2 id="preview-title" className="text-lg font-semibold text-gray-900">How hosts see you</h2>
          <p className="mb-3 text-sm text-gray-600">
            {live
              ? 'Your card on the vendors page, as hosts see it right now.'
              : 'Your card as it will look. Hosts see it once you are approved and have an active package.'}
          </p>
          <div className={live ? '' : 'opacity-80'}>
            <VendorCard as="div" vendor={vendorCardFromProfile(provider)} verified={status === 'approved'} />
          </div>
        </section>
      </div>

      <ListPanel
        title="My packages"
        shown={shown.length}
        controls={(
          <>
            <FilterSelect value={filter} onChange={setFilter} options={FILTERS} />
            <Link to="/vendor/packages" className="text-sm font-medium text-emerald-700 hover:underline">Manage packages →</Link>
          </>
        )}
      >
        {packages.length === 0 && (
          <PanelEmpty title="No packages yet">
            <Link to="/vendor/packages/new" className="font-medium text-emerald-700 underline">Create your first package</Link> so hosts can book you.
          </PanelEmpty>
        )}
        {packages.length > 0 && shown.length === 0 && <PanelNote>No packages here.</PanelNote>}

        {shown.length > 0 && (
          <RowList columns={COLUMNS} headings={['Package', 'Price', 'Guests', 'Status', 'Actions']}>
            {shown.map((pkg) => (
              <Row key={pkg._id} columns={COLUMNS}>
                <span className="font-semibold text-gray-900">{pkg.name}</span>
                <span className="text-gray-700">{packagePriceLabel(pkg)}</span>
                <span className="text-gray-700">{packageGuestsLabel(pkg)}</span>
                <span>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${pkg.isActive ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'}`}>
                    {pkg.isActive ? 'Active' : 'Inactive'}
                  </span>
                </span>
                <RowActions>
                  <Link to={`/vendor/packages/${pkg._id}/edit`} className="font-medium text-emerald-700 hover:underline">Edit →</Link>
                </RowActions>
              </Row>
            ))}
          </RowList>
        )}
      </ListPanel>
    </DashboardPage>
  )
}

// "Get your profile ready": each step ticked off or linked to the page where it is done.
function ProfileChecklist({ steps, done }) {
  const complete = done === steps.length
  return (
    <section aria-labelledby="checklist-title" className="self-start rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-5 py-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="checklist-title" className="text-lg font-semibold text-gray-900">
            {complete ? 'Your profile is ready' : 'Get your profile ready'}
          </h2>
          <span className="text-sm font-medium text-gray-600">{done} of {steps.length} done</span>
        </div>
        <div
          role="progressbar"
          aria-label="Profile steps done"
          aria-valuemin={0}
          aria-valuemax={steps.length}
          aria-valuenow={done}
          className="mt-3 h-2 overflow-hidden rounded-full bg-gray-100"
        >
          <div className="h-full rounded-full bg-emerald-600 transition-all" style={{ width: `${(done / steps.length) * 100}%` }} />
        </div>
      </div>
      <ul className="divide-y divide-gray-100">
        {steps.map((step) => (
          <li key={step.key} className="flex items-center gap-3 px-5 py-3">
            <span
              aria-hidden="true"
              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full ${step.done ? 'bg-emerald-600 text-white' : 'border-2 border-gray-300 text-transparent'}`}
            >
              <svg viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 10.5l3 3 7-7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </span>
            <span className="min-w-0 flex-1">
              <span className={`block text-sm font-medium ${step.done ? 'text-gray-500' : 'text-gray-900'}`}>
                {step.label}<span className="sr-only">{step.done ? ' (done)' : ' (to do)'}</span>
              </span>
              {!step.done && <span className="block text-xs text-gray-600">{step.hint}</span>}
            </span>
            {!step.done && (
              <Link to={step.to} className="shrink-0 rounded-md border border-emerald-700 px-3 py-1.5 text-sm font-medium text-emerald-800 hover:bg-emerald-50">
                {step.action}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
