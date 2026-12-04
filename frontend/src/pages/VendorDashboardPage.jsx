import { useEffect, useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelNote, PRIMARY_BUTTON, Row, RowActions, RowList, SECONDARY_BUTTON, StatTiles,
} from '../components/Dashboard.jsx'
import HiddenProfileBanner from '../components/HiddenProfileBanner.jsx'
import LoadError from '../components/LoadError.jsx'
import { useMyProvider } from '../lib/myProvider.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES, MAX_PHOTOS, packageGuestsLabel, packagePriceLabel } from '../lib/providers.js'

const FILTERS = [
  { value: 'all', label: 'All packages' },
  { value: 'active', label: 'Active' },
  { value: 'inactive', label: 'Inactive' },
]

const COLUMNS = 'md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_8rem_7rem]'

// The verification tile's colour follows the profile's status.
const CREDENTIAL_TONES = { approved: 'text-emerald-700', pending: 'text-amber-700', rejected: 'text-red-700' }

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
  const credential = CREDENTIAL_STYLES[status] || CREDENTIAL_STYLES.not_submitted
  const packages = provider.packages || []
  const active = packages.filter((p) => p.isActive).length
  const shown = packages.filter((p) => filter === 'all' || (filter === 'active') === Boolean(p.isActive))
  const subtitle = [provider.name, CATEGORY_LABELS[provider.category] || provider.category, provider.location && provider.location.address]
    .filter(Boolean).join(' · ')

  const tiles = [
    { key: 'verification', label: 'Verification', value: credential.label, hint: 'Hosts only see approved vendors', tone: CREDENTIAL_TONES[status] },
    { key: 'active', label: 'Active packages', value: active, hint: 'Hosts can book these', tone: 'text-emerald-700' },
    { key: 'inactive', label: 'Inactive packages', value: packages.length - active, hint: 'Hidden from hosts' },
    { key: 'photos', label: 'Photos', value: `${(provider.photos || []).length} of ${MAX_PHOTOS}`, hint: 'Shown on your public profile' },
  ]

  return (
    <DashboardPage
      {...heading}
      subtitle={subtitle}
      actions={(
        <>
          <Link to="/vendor/profile/edit" className={PRIMARY_BUTTON}>Edit profile</Link>
          <Link to="/vendor/documents" className={SECONDARY_BUTTON}>Business documents</Link>
          <Link to="/vendor/availability" className={SECONDARY_BUTTON}>Availability calendar</Link>
          <Link to={`/providers/${provider._id}`} className={SECONDARY_BUTTON}>View public profile</Link>
        </>
      )}
    >
      <Notice>{notice}</Notice>
      <div className="mt-6 empty:hidden"><HiddenProfileBanner provider={provider} /></div>

      <StatTiles tiles={tiles} />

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
