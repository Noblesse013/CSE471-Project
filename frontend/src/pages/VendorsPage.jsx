import { useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import FormField from '../components/FormField.jsx'
import LoadError from '../components/LoadError.jsx'
import SelectField from '../components/SelectField.jsx'
import { api } from '../lib/api.js'
import { formatTaka } from '../lib/events.js'
import { CATEGORY_LABELS, PROVIDER_CATEGORIES } from '../lib/providers.js'

const CATEGORY_OPTIONS = [{ value: '', label: 'All vendors' }, ...PROVIDER_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))]

// "Gulshan, Dhaka", or null when the vendor hasn't given a place.
function placeLabel(location) {
  if (!location) return null
  return [location.area, location.city].filter(Boolean).join(', ') || location.address || null
}

// /vendors (#21): find vendors to book. Open to everyone. The server only ever returns vendors that
// an admin approved (isBookable), so nothing is hidden here in the browser. Results are fetched
// fresh every time (never saved), so a vendor whose approval was revoked is gone on the next load.
export default function VendorsPage() {
  const { user } = useAuth()
  const [params, setParams] = useSearchParams()
  const category = params.get('category') || ''
  const area = params.get('area') || ''
  const [form, setForm] = useState({ category, area })
  const [areaError, setAreaError] = useState('')
  const [version, setVersion] = useState(0)
  const [result, setResult] = useState({ key: null, vendors: null, error: null })

  const query = new URLSearchParams(Object.entries({ category, area }).filter(([, value]) => value)).toString()
  const key = `${query}/${version}`

  useEffect(() => {
    let active = true
    api(`/api/search/providers${query ? `?${query}` : ''}`).then(
      ({ data }) => active && setResult({ key, vendors: Array.isArray(data) ? data : [], error: null }),
      (error) => active && setResult({ key, vendors: null, error }),
    )
    return () => { active = false }
  }, [query, key])

  function search(event) {
    event.preventDefault()
    const text = form.area.trim()
    if (text.length === 1) {
      setAreaError('Type at least 2 letters, or leave it empty.')
      return
    }
    setAreaError('')
    const next = {}
    if (form.category) next.category = form.category
    if (text) next.area = text
    setParams(next)
    setVersion((v) => v + 1) // the same search again still asks the server
  }

  function clear() {
    setForm({ category: '', area: '' })
    setAreaError('')
    setParams({})
  }

  const loading = result.key !== key
  const filtered = Boolean(category || area)

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <p className="text-sm text-gray-500">Vendors</p>
      <h1 className="text-2xl font-semibold text-gray-900">Find vendors for your event</h1>
      <p className="mt-1 text-sm text-gray-600">Venues, restaurants, caterers and planners. Every vendor here was checked by an admin.</p>
      {user && user.role === 'host' && (
        <p className="mt-2 text-sm">
          <Link to="/vendors/search" className="font-medium text-emerald-700 hover:underline">
            Search by your event's location, date, guests and budget →
          </Link>
        </p>
      )}

      <form onSubmit={search} noValidate className="mt-6 grid gap-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:grid-cols-[1fr_1fr_auto] sm:items-end">
        <SelectField
          label="Type"
          name="category"
          options={CATEGORY_OPTIONS}
          value={form.category}
          onChange={(e) => setForm({ ...form, category: e.target.value })}
        />
        <FormField
          label="Area or city"
          name="area"
          placeholder="e.g. Gulshan"
          maxLength={100}
          value={form.area}
          error={areaError}
          onChange={(e) => { setForm({ ...form, area: e.target.value }); setAreaError('') }}
        />
        <div className="flex gap-2">
          <button type="submit" className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800">
            Search
          </button>
          {filtered && (
            <button type="button" onClick={clear} className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
              Clear
            </button>
          )}
        </div>
      </form>

      <section className="mt-6" aria-live="polite" aria-busy={loading}>
        {loading && <p className="text-gray-500">Loading vendors…</p>}
        {!loading && result.error && (
          <LoadError error={result.error} onRetry={() => setVersion((v) => v + 1)} what="vendors" />
        )}
        {!loading && result.vendors && result.vendors.length === 0 && (
          <div className="rounded-xl border border-dashed border-gray-300 bg-white p-8 text-center text-gray-600">
            <p className="font-medium text-gray-900">No vendors found</p>
            <p className="mt-1 text-sm">{filtered ? 'Try another type or area.' : 'Approved vendors will show up here.'}</p>
          </div>
        )}
        {!loading && result.vendors && result.vendors.length > 0 && (
          <>
            <p className="mb-3 text-sm text-gray-600">{result.vendors.length} {result.vendors.length === 1 ? 'vendor' : 'vendors'}</p>
            <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {result.vendors.map((vendor) => {
                const place = placeLabel(vendor.location)
                const capacity = vendor.capacity || {}
                return (
                  <li key={vendor._id} className="flex flex-col rounded-xl border border-gray-200 bg-white p-5 shadow-sm">
                    <h2 className="text-lg font-semibold text-gray-900">
                      <Link to={`/providers/${vendor._id}`} className="hover:underline">{vendor.name || 'Unnamed vendor'}</Link>
                    </h2>
                    <p className="text-sm text-gray-600">{CATEGORY_LABELS[vendor.category] || vendor.category || 'Vendor'}</p>
                    <dl className="mt-3 space-y-1 text-sm">
                      <div className="flex gap-2"><dt className="text-gray-500">Where</dt><dd className="text-gray-900">{place || 'Not given'}</dd></div>
                      {capacity.maxGuests > 0 && (
                        <div className="flex gap-2"><dt className="text-gray-500">Guests</dt><dd className="text-gray-900">{capacity.minGuests || 1}–{capacity.maxGuests}</dd></div>
                      )}
                      <div className="flex gap-2">
                        <dt className="text-gray-500">Price</dt>
                        <dd className="text-gray-900">{typeof vendor.lowestEstimate === 'number' ? `From ${formatTaka(vendor.lowestEstimate)}` : 'No packages yet'}</dd>
                      </div>
                    </dl>
                    <Link
                      to={`/providers/${vendor._id}`}
                      className="mt-4 self-start rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50"
                    >
                      View profile<span className="sr-only">: {vendor.name}</span>
                    </Link>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </section>
    </main>
  )
}
