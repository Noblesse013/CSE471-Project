import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import MonthCalendar from '../components/MonthCalendar.jsx'
import { api } from '../lib/api.js'
import { addMonths, todayInDhaka, useMonthAvailability } from '../lib/availability.js'
import { formatTaka } from '../lib/events.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES, SHIFT_LABELS, mapUrl } from '../lib/providers.js'

// /providers/:id, the public vendor profile. Anyone can open approved vendors; an unapproved one
// is visible only to its owner and admins (the API answers 404 for everyone else).
export default function ProviderProfilePage() {
  const { id } = useParams()
  const { user } = useAuth()
  const [provider, setProvider] = useState(null)
  const [loadError, setLoadError] = useState(null)
  // Availability (#18): one month at a time, free/busy only. The profile still shows if it fails.
  const thisMonth = todayInDhaka().slice(0, 7)
  const [month, setMonth] = useState(thisMonth)
  const { data: availability, loading: availabilityLoading, error: availabilityError } = useMonthAvailability(id, month)

  useEffect(() => {
    let active = true
    api(`/api/providers/${id}`).then(
      ({ data }) => active && setProvider(data),
      (error) => active && setLoadError(error),
    )
    return () => { active = false }
  }, [id])

  if (loadError) {
    const notFound = ['PROVIDER_NOT_FOUND', 'INVALID_ID'].includes(loadError.code)
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <h1 className="text-xl font-semibold text-gray-900">{notFound ? 'Vendor not found' : 'Couldn’t load this vendor'}</h1>
        <p className="mt-2 text-gray-600">{notFound ? 'It may not be approved yet, or it no longer exists.' : loadError.message}</p>
      </main>
    )
  }
  if (!provider) return <main className="mx-auto max-w-3xl px-4 py-10 text-gray-500">Loading…</main>

  const isOwner = Boolean(user) && provider.owner === user._id
  const approved = provider.credential.status === 'approved'
  const credential = CREDENTIAL_STYLES[provider.credential.status] || CREDENTIAL_STYLES.not_submitted
  const packages = provider.packages.filter((p) => p.isActive)
  const { location } = provider
  const hasPoint = location.lat !== null && location.lon !== null

  return (
    <main className="mx-auto max-w-4xl px-4 py-10">
      {isOwner && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
          <span>
            This is how hosts see your profile.
            {!approved && ' They can’t see it until an admin approves your documents.'}
          </span>
          <Link to="/vendor/profile/edit" className="font-medium underline">Edit profile</Link>
        </div>
      )}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-semibold text-gray-900">{provider.name}</h1>
          <p className="mt-1 text-gray-600">{CATEGORY_LABELS[provider.category] || provider.category}</p>
        </div>
        <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${credential.className}`}>
          {approved ? 'Verified vendor' : credential.label}
        </span>
      </header>

      {provider.photos.length > 0 && (
        <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3" aria-label="Photos">
          {provider.photos.map((photo, index) => (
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
                      <p className="font-semibold text-emerald-800">
                        {formatTaka(pkg.price)}
                        <span className="text-sm font-normal text-gray-600">{pkg.pricingType === 'per_guest' ? ' per guest' : ' total'}</span>
                      </p>
                    </div>
                    {pkg.description && <p className="mt-1 text-sm text-gray-700">{pkg.description}</p>}
                    <p className="mt-1 text-sm text-gray-600">
                      {pkg.maxGuests ? `${pkg.minGuests}–${pkg.maxGuests} guests` : `From ${pkg.minGuests} guests`}
                    </p>
                    {pkg.inclusions.length > 0 && (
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
                {availability && <ul className="mt-2 flex flex-wrap gap-2 text-sm">
                  {availability.shifts.map((shift) => (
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
            <p className="mt-2 text-sm"><a href={`mailto:${provider.email}`} className="text-emerald-700 hover:underline">{provider.email}</a></p>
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
          {provider.capacity.maxGuests && (
            <section className="rounded-lg border border-gray-200 bg-white p-4">
              <h2 className="font-semibold text-gray-900">Guests</h2>
              <p className="mt-2 text-sm text-gray-700">{provider.capacity.minGuests}–{provider.capacity.maxGuests}</p>
            </section>
          )}
        </aside>
      </div>
    </main>
  )
}
