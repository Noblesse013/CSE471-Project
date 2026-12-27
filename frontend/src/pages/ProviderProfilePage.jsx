import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import HiddenProfileBanner from '../components/HiddenProfileBanner.jsx'
import LoadError from '../components/LoadError.jsx'
import MonthCalendar from '../components/MonthCalendar.jsx'
import PackagePrices from '../components/PackagePrices.jsx'
import ProviderReviews from '../components/ProviderReviews.jsx'
import VendorCard from '../components/VendorCard.jsx'
import { glanceFacts, goodToKnow, similarVendors } from '../lib/providerProfile.js'
import { ratingText } from '../lib/reviews.js'
import { photoCredit } from '../lib/vendorPhotoCredits.js'
import { api } from '../lib/api.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES, SHIFT_LABELS, mapUrl } from '../lib/providers.js'
import { addMonths, todayInDhaka, useMonthAvailability } from '../lib/availability.js'
import NotFoundPage from './NotFoundPage.jsx'
import { PageLoading } from '../components/Motion.jsx'

// Photos shown before "+N more" opens the rest.
const MOSAIC = 5

// /vendors/:slug (or the older /providers/:id), the public vendor profile. Anyone can open bookable vendors (#21); any other one
// is visible only to its owner and admins (the API answers 404 for everyone else, shown as
// "Vendor not found"). Always loaded fresh from the server, never from a saved copy.
export default function ProviderProfilePage() {
  const { id } = useParams()
  const { user } = useAuth()
  const navigate = useNavigate()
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

  // Opened by id, by an old slug (from before a rename) or on /providers/: move to the readable
  // address, keeping the page in history only once. The server accepts all of these.
  const loaded = result.key === key ? result.provider : null
  const slug = loaded && loaded.slug
  useEffect(() => {
    if (slug && (slug !== id || !window.location.pathname.startsWith('/vendors/'))) {
      navigate(`/vendors/${slug}${window.location.search}${window.location.hash}`, { replace: true })
    }
  }, [slug, id, navigate])

  // The tab title and the canonical address, so a shared or indexed link is the readable one.
  const name = loaded && loaded.name
  useEffect(() => {
    if (!name) return undefined
    const before = document.title
    document.title = `${name} · Utshob`
    let link = document.querySelector('link[rel="canonical"]')
    const added = !link
    if (added) {
      link = document.createElement('link')
      link.rel = 'canonical'
      document.head.appendChild(link)
    }
    if (slug) link.href = `${window.location.origin}/vendors/${slug}`
    return () => {
      document.title = before
      if (added) link.remove()
    }
  }, [name, slug])

  function retry() {
    setVersion((v) => v + 1)
    reloadAvailability()
  }

  if (result.key !== key) return <PageLoading width="page-narrow" />
  if (result.error) {
    if (['PROVIDER_NOT_FOUND', 'INVALID_ID'].includes(result.error.code)) {
      return <NotFoundPage title="Vendor not found" message="This vendor doesn't exist or can't be booked right now." />
    }
    return (
      <main className="page-narrow">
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
    <main className="page-narrow">
      {isOwner && (
        <div className="mb-6 space-y-3">
          <div className="alert alert-success flex items-center justify-between gap-3">
            <span>{approved ? 'This is how hosts see your profile.' : 'This is how hosts will see your profile once it is approved.'}</span>
            <Link to="/vendor/profile/edit" className="font-medium underline">Edit profile</Link>
          </div>
          <HiddenProfileBanner provider={provider} />
        </div>
      )}
      {user && user.role === 'admin' && (
        <p className="mb-6 rounded-md bg-gray-50 px-4 py-3 text-sm text-gray-700">
          Admin view.{' '}
          <Link to={`/admin/review/${provider._id}`} className="link">
            Review this vendor{approved ? ' or revoke the approval' : ''}
          </Link>
        </p>
      )}

      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="page-title">{provider.name}</h1>
          <p className="mt-1 text-gray-600">
            {CATEGORY_LABELS[provider.category] || provider.category}
            {provider.rating && provider.rating.count > 0 && <>{' · '}<span className="font-semibold text-amber-700">{ratingText(provider.rating)}</span></>}
          </p>
          {user && user.role === 'host' && approved && (
            // UI STYLE: green "Request a quote" button for hosts (#101).
            <Link to={`/quotations/new?provider=${provider._id}`} className="btn btn-primary mt-3">
              Request a quote
            </Link>
          )}
        </div>
        {provider.isSample ? (
          <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-900">Sample listing</span>
        ) : (
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${credential.className}`}>
            {approved ? 'Verified vendor' : credential.label}
          </span>
        )}
      </header>

      {provider.isSample && (
        <p className="mt-4 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Sample listing.</strong> This business is real, but it doesn't run this page and isn't connected to Utshob. The photos, packages and prices are examples for this demo; contact the business directly for real ones.
        </p>
      )}

      {photos.length > 0 && <PhotoMosaic photos={photos} name={provider.name} />}

      <GlanceTiles facts={glanceFacts(provider)} />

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
              <PackagePrices provider={provider} packages={packages} />
            )}
          </section>

          <section aria-labelledby="good-to-know">
            <h2 id="good-to-know" className="text-lg font-semibold text-gray-900">Good to know</h2>
            <ul className="mt-3 space-y-2 rounded-[14px] border-2 border-ink/15 bg-butter/40 p-4 text-sm text-gray-800">
              {goodToKnow(provider).map((note) => (
                <li key={note} className="flex gap-2">
                  <span aria-hidden="true" className="mt-0.5 text-leaf-dark">✓</span>
                  <span>{note}</span>
                </li>
              ))}
            </ul>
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
                <div className="card mt-4 max-w-md p-4">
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
          <section className="card p-4">
            <h2 className="font-semibold text-gray-900">Contact</h2>
            {provider.isSample
              ? <p className="mt-2 text-sm text-gray-600">Not listed for this sample. Contact the business directly.</p>
              : provider.email
              ? <p className="mt-2 text-sm"><a href={`mailto:${provider.email}`} className="link break-all">{provider.email}</a></p>
              : <p className="mt-2 text-sm text-gray-600">Not given</p>}
            {provider.phone && <p className="mt-1 text-sm"><a href={`tel:${provider.phone}`} className="link">{provider.phone}</a></p>}
          </section>
          <section className="card p-4">
            <h2 className="font-semibold text-gray-900">Location</h2>
            <p className="mt-2 text-sm text-gray-700">{location.address || 'Not given'}</p>
            {hasPoint && (
              <a href={mapUrl(location)} target="_blank" rel="noreferrer" className="link text-sm mt-2 inline-block">
                Open in map ↗
              </a>
            )}
          </section>
          {capacity.maxGuests > 0 && (
            <section className="card p-4">
              <h2 className="font-semibold text-gray-900">Guests</h2>
              <p className="mt-2 text-sm text-gray-700">{capacity.minGuests || 1}–{capacity.maxGuests}</p>
            </section>
          )}
        </aside>
      </div>
      <ProviderReviews providerId={id} />
      {approved && <SimilarVendors provider={provider} />}
    </main>
  )
}

// A big first photo and up to four more; the last tile opens the rest ("+12 more").
function PhotoMosaic({ photos, name }) {
  const [showAll, setShowAll] = useState(false)
  const shown = showAll ? photos : photos.slice(0, MOSAIC)
  const hidden = photos.length - shown.length
  // Demo photos from Wikimedia Commons carry their author and licence; a vendor's own uploads don't.
  const credits = photos.map((p) => photoCredit(p.url)).filter(Boolean)
  const unique = credits.filter((c, i) => credits.findIndex((o) => o.source === c.source) === i)
  return (
    <>
    <ul className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4" aria-label="Photos">
      {shown.map((photo, index) => {
        const last = !showAll && hidden > 0 && index === shown.length - 1
        return (
          <li key={photo._id || photo.url} className={`relative overflow-hidden rounded-lg ${index === 0 ? 'col-span-2 row-span-2' : 'aspect-[4/3]'}`}>
            <img src={photo.url} alt={`${name}, photo ${index + 1}`} className="h-full w-full object-cover" />
            {last && (
              <button
                type="button"
                onClick={() => setShowAll(true)}
                className="absolute inset-0 flex items-center justify-center bg-ink/60 font-display text-xl text-white transition-colors hover:bg-ink/70"
              >
                <span aria-hidden="true">{`+${hidden} more`}</span>
                <span className="sr-only">{`Show ${hidden} more photos`}</span>
              </button>
            )}
          </li>
        )
      })}
    </ul>
    {unique.length > 0 && (
      <p className="mt-2 text-xs text-gray-500">
        Photos from Wikimedia Commons:{' '}
        {unique.map((c, i) => (
          <span key={c.source}>
            <a href={c.source} target="_blank" rel="noopener noreferrer" className="underline">{c.author}</a> ({c.license}){i < unique.length - 1 ? ', ' : ''}
          </span>
        ))}
      </p>
    )}
    </>
  )
}

// "At a glance": the rating, events done through Utshob, guests and since when.
function GlanceTiles({ facts }) {
  return (
    <section aria-labelledby="glance-title" className="mt-6">
      <h2 id="glance-title" className="sr-only">At a glance</h2>
      <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {facts.map((fact) => (
          <div key={fact.label} className="rounded-[14px] border-2 border-ink bg-paper px-4 py-3 shadow-[3px_3px_0_var(--color-ink)]">
            <dt className="text-xs font-bold uppercase tracking-wide text-gray-600">{fact.label}</dt>
            <dd className="mt-1 font-display text-2xl leading-tight text-ink">{fact.value}</dd>
            <dd className="text-xs font-medium text-gray-600">{fact.hint}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

// Three other vendors of the same type, from the public search. Left out if it fails or is empty.
function SimilarVendors({ provider }) {
  const [vendors, setVendors] = useState([])
  useEffect(() => {
    let active = true
    api(`/api/search/providers?category=${encodeURIComponent(provider.category)}`).then(
      ({ data }) => active && setVendors(similarVendors(data, provider)),
      () => active && setVendors([]),
    )
    return () => { active = false }
  }, [provider])
  if (vendors.length === 0) return null
  return (
    <section aria-labelledby="similar-title" className="mt-10">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="similar-title" className="text-lg font-semibold text-gray-900">Similar vendors</h2>
        <Link to={`/vendors?category=${provider.category}`} className="link text-sm">See all {(CATEGORY_LABELS[provider.category] || 'vendor').toLowerCase()}s →</Link>
      </div>
      <ul className="mt-4 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {vendors.map((vendor) => <VendorCard key={vendor._id} vendor={vendor} />)}
      </ul>
    </section>
  )
}
