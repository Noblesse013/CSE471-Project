import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import FormField from '../components/FormField.jsx'
import LoadError from '../components/LoadError.jsx'
import VendorCard from '../components/VendorCard.jsx'
import { api } from '../lib/api.js'
import { PROVIDER_CATEGORIES } from '../lib/providers.js'
import PriceSlider from '../components/PriceSlider.jsx'
import { inPriceRange, isWholeRange, priceRangeFromParams, priceRangeParams, readSavedVendors, toggleSavedVendor } from '../lib/vendorBrowse.js'
import { AnimatedNumber, Skeleton } from '../components/Motion.jsx'

const TYPE_CHIPS = [{ value: '', label: 'All' }, ...PROVIDER_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))]

function chipClass(active) {
  return `rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
    active ? 'bg-gray-900 text-white' : 'border border-gray-300 bg-white text-gray-800 hover:bg-gray-50'
  }`
}

// /vendors (#21): find vendors to book. Open to everyone. The server only ever returns vendors that
// an admin approved (isBookable), so nothing is hidden here in the browser. Results are fetched
// fresh every time (never saved), so a vendor whose approval was revoked is gone on the next load.
// Type and area are asked from the server; the price range and "Saved" filter the loaded list,
// live while a slider handle moves (the address bar catches up once it stops).
export default function VendorsPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const category = params.get('category') || ''
  const area = params.get('area') || ''
  const urlRange = priceRangeFromParams(params)
  // The range while a handle is being dragged; null once the address bar has it.
  const [draft, setDraft] = useState(null)
  const range = draft || urlRange
  const savedOnly = params.get('saved') === '1'
  const [areaText, setAreaText] = useState(area)
  const [areaError, setAreaError] = useState('')
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState({ key: null, vendors: null, error: null })
  const [saved, setSaved] = useState(() => readSavedVendors())

  const query = new URLSearchParams(Object.entries({ category, area }).filter(([, value]) => value)).toString()
  const key = `${query}/${version}`

  useEffect(() => {
    let active = true
    // limit=50: every vendor of a type, not only the first 10 the search gives by default.
    api(`/api/search/providers?${query ? `${query}&` : ''}limit=50`).then(
      ({ data }) => active && setResult({ key, vendors: Array.isArray(data) ? data : [], error: null }),
      (error) => active && setResult({ key, vendors: null, error }),
    )
    return () => { active = false }
  }, [query, key])

  // Changes some filters and keeps the others in the address bar. An old ?budget= band becomes
  // ?min=&max= the first time anything changes.
  function setFilters(changes, options) {
    const next = { category, area, ...priceRangeParams(urlRange), saved: savedOnly ? '1' : '', ...changes }
    setParams(Object.fromEntries(Object.entries(next).filter(([, value]) => value)), options)
  }

  // Dragging updates the list at once; the address bar follows a moment after the handle stops,
  // replacing the entry, so Back doesn't step through every position.
  useEffect(() => {
    if (!draft) return undefined
    const timer = setTimeout(() => {
      const next = { category, area, ...priceRangeParams(draft), saved: savedOnly ? '1' : '' }
      setParams(Object.fromEntries(Object.entries(next).filter(([, value]) => value)), { replace: true })
      setDraft(null)
    }, 350)
    return () => clearTimeout(timer)
  }, [draft, category, area, savedOnly, setParams])

  function searchArea(event) {
    event.preventDefault()
    const text = areaText.trim()
    if (text.length === 1) {
      setAreaError('Type at least 2 letters, or leave it empty.')
      return
    }
    setAreaError('')
    setFilters({ area: text })
    setVersion((v) => v + 1) // the same search again still asks the server
  }

  function clear() {
    setAreaText('')
    setAreaError('')
    setDraft(null)
    setParams({})
  }

  const loading = result.key !== key
  const filtered = Boolean(category || area || !isWholeRange(range) || savedOnly)
  const shown = (result.vendors || [])
    .filter((vendor) => inPriceRange(vendor.lowestEstimate, range))
    .filter((vendor) => !savedOnly || saved.includes(vendor._id))

  return (
    <main className="page">
      <p className="text-sm text-gray-500">Vendors</p>
      <h1 className="page-title">Find vendors for your event</h1>
      <p className="mt-1 text-sm text-gray-600">Venues, restaurants, caterers and planners. Every vendor here was checked by an admin, and sample listings are marked.</p>
      {user && user.role === 'host' && (
        <p className="mt-2 text-sm">
          <Link to="/vendors/search" className="link">
            Search by your event's location, date, guests and budget →
          </Link>
        </p>
      )}

      <div className="mt-6 space-y-4 card p-4 sm:p-5">
        <div role="group" aria-label="Vendor type" className="flex flex-wrap gap-2">
          {TYPE_CHIPS.map((chip) => (
            <button key={chip.value || 'all'} type="button" aria-pressed={category === chip.value} onClick={() => setFilters({ category: chip.value })} className={chipClass(category === chip.value)}>
              {chip.label}
            </button>
          ))}
        </div>

        <form onSubmit={searchArea} noValidate className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <FormField
            label="Area or city"
            name="area"
            maxLength={100}
            value={areaText}
            error={areaError}
            onChange={(e) => { setAreaText(e.target.value); setAreaError('') }}
          />
          <button type="submit" className="btn btn-primary">
            Search
          </button>
        </form>

        <PriceSlider value={range} onChange={setDraft} prices={(result.vendors || []).map((vendor) => vendor.lowestEstimate)} />

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" aria-pressed={savedOnly} onClick={() => setFilters({ saved: savedOnly ? '' : '1' })} className={`${chipClass(savedOnly)} sm:ml-auto`}>
            Saved ({saved.length})
          </button>
          {filtered && (
            <button type="button" onClick={clear} className="px-2 py-2 text-sm font-medium text-emerald-800 hover:underline">
              Clear all
            </button>
          )}
        </div>
      </div>

      <section className="mt-6" aria-live="polite" aria-busy={loading}>
        {loading && (
          <div aria-busy="true" className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <p className="sr-only" role="status">Loading vendors…</p>
            {[0, 1, 2].map((i) => (
              <div key={i} className="card overflow-hidden">
                <Skeleton className="aspect-[4/3] rounded-none" />
                <div className="p-4"><Skeleton className="h-5 w-1/2" /><Skeleton className="mt-2 h-3 w-3/4" /><Skeleton className="mt-4 h-10 rounded-full" /></div>
              </div>
            ))}
          </div>
        )}
        {!loading && result.error && (
          <LoadError error={result.error} onRetry={() => setVersion((v) => v + 1)} what="vendors" />
        )}
        {!loading && result.vendors && shown.length === 0 && (
          <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center text-gray-600">
            <p className="font-medium text-gray-900">{savedOnly && !saved.length ? 'No saved vendors yet' : 'No vendors found'}</p>
            <p className="mt-1 text-sm">
              {savedOnly && !saved.length
                ? 'Tap the heart on a vendor to keep it here.'
                : filtered ? 'Try another type, area or price.' : 'Approved vendors will show up here.'}
            </p>
          </div>
        )}
        {!loading && result.vendors && shown.length > 0 && (
          <>
            <p className="mb-3 text-sm text-gray-600"><span className="font-display text-base text-ink"><AnimatedNumber value={shown.length} duration={450} /></span> {shown.length === 1 ? 'vendor' : 'vendors'}</p>
            <ul className="stagger grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {shown.map((vendor) => (
                <VendorCard
                  key={vendor._id}
                  vendor={vendor}
                  saved={saved.includes(vendor._id)}
                  onToggleSave={(id) => setSaved(toggleSavedVendor(id))}
                />
              ))}
            </ul>
            <p className="mt-4 text-xs text-gray-500">Saved vendors are kept in this browser.</p>
          </>
        )}
      </section>
    </main>
  )
}
