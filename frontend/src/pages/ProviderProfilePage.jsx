import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import HiddenProfileBanner from '../components/HiddenProfileBanner.jsx'
import LoadError from '../components/LoadError.jsx'
import MonthCalendar from '../components/MonthCalendar.jsx'
import ProviderReviews from '../components/ProviderReviews.jsx'
import { api } from '../lib/api.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES, SHIFT_LABELS, mapUrl, packageGuestsLabel, packagePriceLabel } from '../lib/providers.js'
import { addMonths, todayInDhaka, useMonthAvailability } from '../lib/availability.js'
import NotFoundPage from './NotFoundPage.jsx'
//import { CATEGORY_LABELS, CREDENTIAL_STYLES, SHIFT_LABELS, mapUrl } from '../lib/providers.js'

// /providers/:id, the public vendor profile. Anyone can open bookable vendors (#21); any other one
// is visible only to its owner and admins (the API answers 404 for everyone else, shown as
// "Vendor not found"). Always loaded fresh from the server, never from a saved copy.
export default function ProviderProfilePage() {
  const { id } = useParams()
  const { user } = useAuth()
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState({ key: null, provider: null, error: null })
  const key = `${id}/${version}`
  // Availability (#18): one month at a time, free/busy only. The profile still shows if it fails.
  const thisMonth = todayInDhaka().slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const {
    data: availability,
    loading: availabilityLoading,
    error: availabilityError,
    reload: reloadAvailability,
  } = useMonthAvailability(id, month)

  useEffect(() => {
    let active = true
    api(`/api/providers/${id}`).then(
      ({ data }) => active && setResult({ key, provider: data, error: null }),
      (error) => active && setResult({ key, provider: null, error }),
    )
    return () => { active = false }
  }, [id, key])

  function retry() {
    setVersion((v) => v + 1)
    reloadAvailability()
  }

  if (result.key !== key) return <main className="mx-auto max-w-3xl px-4 py-10 text-gray-500">Loading…</main>
  if (result.error) {
    if (['PROVIDER_NOT_FOUND', 'INVALID_ID'].includes(result.error.code)) {
      return <NotFoundPage title="Vendor not found" message="This vendor doesn't exist or can't be booked right now." />
    }
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="mb-4 text-xl font-semibold text-gray-900">Vendor profile</h1>
        <LoadError error={result.error} onRetry={retry} what="this vendor" />
      </main>
    )
  }

  // Any of these may be missing on older or half-finished profiles.
  const { provider } = result
  const isOwner = Boolean(user) && provider.owner === user._id
  const status = (provider.credential && provider.credential.status) || 'not_submitted'
  const approved = status === 'approved'
  const credential = CREDENTIAL_STYLES[status] || CREDENTIAL_STYLES.not_submitted
  const photos = (provider.photos || []).filter((photo) => photo && photo.url)
  const packages = (provider.packages || []).filter((p) => p && p.isActive)
  const location = provider.location || {}
  const capacity = provider.capacity || {}
  const hasPoint = typeof location.lat === 'number' && typeof location.lon === 'number'
  const shifts = (availability && availability.shifts) || []

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      {isOwner && (
        <div className="mb-6 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
            <span>{approved ? 'This is how hosts see your profile.' : 'This is how hosts will see your profile once it is approved.'}</span>
            <Link to="/vendor/profile/edit" className="font-medium underline">Edit profile</Link>
          </div>
          <HiddenProfileBanner provider={provider} />
        </div>
      )}
      {user && user.role === 'admin' && (
        <p className="mb-6 rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">
          Admin view.{' '}
          <Link to={`/admin/review/${provider._id}`} className="font-medium text-emerald-700 underline">
            Review this vendor{approved ? ' or revoke the approval' : ''}
          </Link>
        </p>
      )}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">{provider.name}</h1>
          <p className="mt-1 text-gray-600">{CATEGORY_LABELS[provider.category] || provider.category}</p>
          {user && user.role === 'host' && approved && (
            // UI STYLE: green "Request a quote" button for hosts (#101).
            <Link to={`/quotations/new?provider=${provider._id}`} className="mt-3 inline-block rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800">
              Request a quote
            </Link>
          )}
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${credential.className}`}>
          {approved ? 'Verified vendor' : credential.label}
        </span>
      </header>

      {photos.length > 0 && (
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Photos">
          {photos.map((photo, index) => (
            <li key={photo._id} className={index === 0 ? 'col-span-2 row-span-2' : ''}>
              <img src={photo.url} alt={`${provider.name}, photo ${index + 1}`} className="h-full w-full rounded-lg object-cover" />
            </li>
          ))}
        </ul>
      )}

      <div className="mt-8 grid gap-8 md:grid-cols-3">
        <div className="space-y-8 md:col-span-2">
          {provider.description && (
            <section>
              <h2 className="text-lg font-semibold text-gray-900">About</h2>
              <p className="mt-2 whitespace-pre-line text-gray-700">{provider.description}</p>
            </section>
          )}

          <section>
            <h2 className="text-lg font-semibold text-gray-900">Packages</h2>
            {packages.length === 0 ? (
              <p className="mt-2 text-sm text-gray-600">No packages yet.</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {packages.map((pkg) => (
                  <li key={pkg._id} className="rounded-lg border border-gray-200 bg-white p-4">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="font-medium text-gray-900">{pkg.name}</h3>
                      {/* "৳400 per guest" or "৳80,000 flat" (#17) */}
                      <p className="font-semibold text-emerald-800">{packagePriceLabel(pkg)}</p>
                    </div>
                    {pkg.description && <p className="mt-1 text-sm text-gray-700">{pkg.description}</p>}
                    <p className="mt-1 text-sm text-gray-600">{packageGuestsLabel(pkg)}</p>
                    {(pkg.inclusions || []).length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-2">
                        {pkg.inclusions.map((item) => (
                          <li key={item} className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700">{item}</li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h2 className="text-lg font-semibold text-gray-900">Availability</h2>
            {availabilityError ? (
              <p className="mt-2 text-sm text-gray-600">Availability isn&apos;t available right now.</p>
            ) : !availability && availabilityLoading && month === thisMonth ? (
              <p className="mt-2 text-sm text-gray-500">Loading…</p>
            ) : (
              <>
                {shifts.length > 0 && <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                  {shifts.map((shift) => (
                    <li key={shift.name} className={`rounded-md px-3 py-1 ${shift.isAvailable ? 'bg-emerald-50 text-emerald-800' : 'bg-gray-100 text-gray-500 line-through'}`}>
                      {SHIFT_LABELS[shift.name] || shift.name} {shift.startTime}–{shift.endTime}
                    </li>
                  ))}
                </ul>}
                <div className="mt-4 max-w-md rounded-lg border border-gray-200 bg-white p-4">
                  <MonthCalendar
                    month={month}
                    onMonthChange={setMonth}
                    minMonth={thisMonth}
                    maxMonth={addMonths(thisMonth, 12)}
                    calendar={availability && availability.calendar}
                    today={availability ? availability.today : todayInDhaka()}
                    loading={availabilityLoading}
                  />
                </div>
              </>
            )}
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="font-semibold text-gray-900">Contact</h2>
            {provider.email
              ? <p className="mt-2 text-sm"><a href={`mailto:${provider.email}`} className="break-all text-emerald-700 hover:underline">{provider.email}</a></p>
              : <p className="mt-2 text-sm text-gray-600">Not given</p>}
            {provider.phone && <p className="mt-1 text-sm"><a href={`tel:${provider.phone}`} className="text-emerald-700 hover:underline">{provider.phone}</a></p>}
          </section>
          <section className="rounded-lg border border-gray-200 bg-white p-4">
            <h2 className="font-semibold text-gray-900">Location</h2>
            <p className="mt-2 text-sm text-gray-700">{location.address || 'Not given'}</p>
            {hasPoint && (
              <a href={mapUrl(location)} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm text-emerald-700 hover:underline">
                Open in map ↗
              </a>
            )}
          </section>
          {capacity.maxGuests > 0 && (
            <section className="rounded-lg border border-gray-200 bg-white p-4">
              <h2 className="font-semibold text-gray-900">Guests</h2>
              <p className="mt-2 text-sm text-gray-700">{capacity.minGuests || 1}–{capacity.maxGuests}</p>
            </section>
          )}
        </aside>
      </div>
      <ProviderReviews providerId={id} />
    </main>
  )
}
