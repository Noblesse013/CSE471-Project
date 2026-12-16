import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import FormField from '../components/FormField.jsx'
import LoadError from '../components/LoadError.jsx'
import PageHeading from '../components/PageHeading.jsx'
import ProviderMatchCard from '../components/ProviderMatchCard.jsx'
import SelectField from '../components/SelectField.jsx'
import { api } from '../lib/api.js'
import { todayInDhaka } from '../lib/availability.js'
import { formatTaka } from '../lib/events.js'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import { CATEGORY_LABELS, PROVIDER_CATEGORIES } from '../lib/providers.js'
import {
  DEFAULT_RADIUS_KM,
  EMPTY_SEARCH,
  LOCATION_NOT_FOUND_MESSAGE,
  NO_MATCH_REASONS,
  SEARCH_ENDPOINT,
  SEARCH_FIELDS,
  SEARCH_PREFERENCES,
  buildSearchQuery,
  dateLabel,
  searchErrorMessage,
  validateSearch,
} from '../lib/providerSearch.js'

const CATEGORY_OPTIONS = [{ value: '', label: 'All categories' }, ...PROVIDER_CATEGORIES.map((c) => ({ value: c.value, label: c.label }))]
const FIELD_ORDER = ['location', 'category', 'date', 'guestCount', 'budget', 'radiusKm']
const focusRing = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700'

// /vendors/search (#98): a host enters the event's place, date, guests, budget and preferences
// and gets up to 10 matching providers per category. The search runs only when the form is
// submitted (never while typing), and only our backend is called; it does the geocoding.
export default function ProviderSearchPage() {
  const [values, setValues] = useState(EMPTY_SEARCH)
  const [errors, setErrors] = useState({})
  const [searching, setSearching] = useState(false)
  const [failure, setFailure] = useState(null) // an ApiError that isn't about one field
  const [response, setResponse] = useState(null)
  const inFlight = useRef(false)
  const formRef = useRef(null)

  function set(field, value) {
    setValues((v) => ({ ...v, [field]: value }))
    setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))
  }

  function togglePreference(key) {
    setValues((v) => ({
      ...v,
      preferences: v.preferences.includes(key) ? v.preferences.filter((k) => k !== key) : [...v.preferences, key],
    }))
  }

  function focusFirstError(found) {
    const first = FIELD_ORDER.find((f) => found[f])
    if (first && formRef.current) formRef.current.elements.namedItem(first)?.focus()
  }

  async function search(event) {
    event.preventDefault()
    if (inFlight.current) return // one search at a time: the backend geocodes at most once a second

    const found = validateSearch(values)
    setErrors(found)
    if (Object.keys(found).length) {
      focusFirstError(found)
      return
    }

    inFlight.current = true
    setSearching(true)
    setFailure(null)
    try {
      const json = await api(`${SEARCH_ENDPOINT}?${buildSearchQuery(values)}`)
      setResponse(json)
    } catch (error) {
      setResponse(null)
      // A place the backend can't find is about the location field, so show it there.
      const fieldError = error.code === 'LOCATION_NOT_FOUND'
        ? { location: LOCATION_NOT_FOUND_MESSAGE }
        : fieldErrorFrom(error, SEARCH_FIELDS)
      if (fieldError && !fieldError.preferences) {
        setErrors(fieldError)
        focusFirstError(fieldError)
      } else {
        setFailure(error)
      }
    } finally {
      inFlight.current = false
      setSearching(false)
    }
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-10">
      <PageHeading
        eyebrow="Find providers"
        title="Search providers for your event"
        subtitle="Tell us where, when and how big. We'll show up to 10 approved providers in each category that fit."
      >
        <Link to="/vendors" className={`rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 ${focusRing}`}>
          Browse all vendors
        </Link>
      </PageHeading>

      <form
        ref={formRef}
        onSubmit={search}
        noValidate
        aria-describedby="search-form-help"
        className="mt-6 rounded-xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6"
      >
        <p id="search-form-help" className="text-sm text-gray-600">Fields marked * are required.</p>
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-1">
            <FormField
              label="Location *"
              name="location"
              placeholder="e.g. Gulshan, Dhaka"
              autoComplete="off"
              maxLength={200}
              required
              value={values.location}
              error={errors.location}
              hint="An area or address in Bangladesh."
              onChange={(e) => set('location', e.target.value)}
            />
          </div>
          <SelectField
            label="Category"
            name="category"
            options={CATEGORY_OPTIONS}
            value={values.category}
            error={errors.category}
            onChange={(e) => set('category', e.target.value)}
          />
          <FormField
            label="Event date *"
            name="date"
            type="date"
            min={todayInDhaka()}
            required
            value={values.date}
            error={errors.date}
            onChange={(e) => set('date', e.target.value)}
          />
          <FormField
            label="Guest count *"
            name="guestCount"
            type="number"
            inputMode="numeric"
            min={1}
            step={1}
            required
            value={values.guestCount}
            error={errors.guestCount}
            onChange={(e) => set('guestCount', e.target.value)}
          />
          <FormField
            label="Budget (৳) *"
            name="budget"
            type="number"
            inputMode="decimal"
            min={1}
            required
            value={values.budget}
            error={errors.budget}
            hint="The most you want to spend with one provider."
            onChange={(e) => set('budget', e.target.value)}
          />
          <FormField
            label="Search radius (km)"
            name="radiusKm"
            type="number"
            inputMode="decimal"
            min={1}
            placeholder={String(DEFAULT_RADIUS_KM)}
            value={values.radiusKm}
            error={errors.radiusKm}
            hint={`Optional. Leave empty for ${DEFAULT_RADIUS_KM} km.`}
            onChange={(e) => set('radiusKm', e.target.value)}
          />
        </div>

        <fieldset className="mt-6">
          <legend className="text-sm font-medium text-gray-800">Preferences</legend>
          <p className="text-xs text-gray-500">Optional. Providers that offer these rank higher; none are left out.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {SEARCH_PREFERENCES.map((pref) => {
              const checked = values.preferences.includes(pref.key)
              return (
                <label
                  key={pref.key}
                  className={`flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-emerald-600 ${
                    checked ? 'border-emerald-600 bg-emerald-50 text-emerald-900' : 'border-gray-300 text-gray-800 hover:bg-gray-50'
                  }`}
                >
                  <input
                    type="checkbox"
                    name="preferences"
                    value={pref.key}
                    checked={checked}
                    onChange={() => togglePreference(pref.key)}
                    className="h-4 w-4 accent-emerald-700"
                  />
                  {pref.label}
                </label>
              )
            })}
          </div>
        </fieldset>

        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <label className="flex cursor-pointer items-start gap-3 text-sm">
            <input
              type="checkbox"
              name="outsideCatering"
              checked={values.outsideCatering}
              onChange={(e) => set('outsideCatering', e.target.checked)}
              aria-describedby="outside-catering-help"
              className="mt-0.5 h-4 w-4 accent-emerald-700"
            />
            <span>
              <span className="font-medium text-gray-900">I am bringing my own caterer</span>
              <span id="outside-catering-help" className="block text-gray-700">
                This is a strict filter: venues and restaurants that don't allow outside catering are left out,
                and any outside-catering fee is added to their price.
              </span>
            </span>
          </label>
        </div>

        {failure && failure.status !== 401 && failure.status !== 403 && (
          <p role="alert" className="mt-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">{searchErrorMessage(failure)}</p>
        )}
        {failure && (failure.status === 401 || failure.status === 403) && (
          <div className="mt-4"><LoadError error={failure} what="provider search" /></div>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <button
            type="submit"
            disabled={searching}
            aria-disabled={searching}
            className={`rounded-md bg-emerald-700 px-5 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-wait disabled:opacity-60 ${focusRing}`}
          >
            {searching ? 'Searching…' : 'Search providers'}
          </button>
          {searching && <span className="text-sm text-gray-600">Looking up the location and matching providers…</span>}
        </div>
      </form>

      <section className="mt-8" aria-live="polite" aria-busy={searching}>
        {searching && <p className="text-gray-500">Searching…</p>}
        {!searching && response && <SearchResults response={response} />}
      </section>
    </main>
  )
}

function SearchResults({ response }) {
  const results = response.results && typeof response.results === 'object' ? response.results : {}
  const reasons = response.noMatchReasons && typeof response.noMatchReasons === 'object' ? response.noMatchReasons : {}
  const criteria = response.criteria || {}
  const categories = Object.keys(results)
  const askedFor = Object.keys(criteria.preferences || {}).filter((k) => k !== 'outsideCatering').length
  const searchedFor = criteria.location

  return (
    <div>
      <div className="rounded-xl border border-gray-200 bg-white p-4 text-sm shadow-sm">
        {response.location ? (
          <p className="text-gray-900">
            <span className="text-gray-500">Near </span>
            <span className="font-medium">{response.location.displayName}</span>
          </p>
        ) : (
          <p role="status" className="text-amber-800">
            We couldn't find “{searchedFor}” on the map, so distances aren't shown. Try a more specific place,
            such as “Gulshan, Dhaka”.
          </p>
        )}
        <p className="mt-1 text-gray-600">
          {[
            criteria.date && dateLabel(criteria.date),
            criteria.guestCount && `${criteria.guestCount} guests`,
            criteria.budget && `budget ${formatTaka(criteria.budget)}`,
            criteria.radiusKm && `within ${criteria.radiusKm} km`,
            criteria.outsideCatering && 'own caterer',
          ].filter(Boolean).join(' · ')}
        </p>
        <p className="mt-1 font-medium text-gray-900">
          {response.count === 0
            ? 'No providers matched this search.'
            : `${response.count} ${response.count === 1 ? 'provider matches' : 'providers match'}.`}
        </p>
      </div>

      {categories.map((category) => {
        const list = Array.isArray(results[category]) ? results[category] : []
        const label = CATEGORY_LABELS[category] || category
        return (
          <section key={category} aria-labelledby={`results-${category}`} className="mt-8">
            <h2 id={`results-${category}`} className="text-lg font-semibold text-gray-900">
              {label} <span className="text-sm font-normal text-gray-500">({list.length})</span>
            </h2>
            {list.length === 0 ? (
              <NoMatch label={label} codes={reasons[category]} />
            ) : (
              <ol className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {list.map((provider, index) => (
                  <li key={provider._id}>
                    <ProviderMatchCard
                      provider={provider}
                      rank={index}
                      date={criteria.date}
                      guestCount={criteria.guestCount}
                      preferencesAsked={askedFor}
                    />
                  </li>
                ))}
              </ol>
            )}
          </section>
        )
      })}
    </div>
  )
}

// An empty category is not an error: say why, and what to change.
function NoMatch({ label, codes }) {
  const known = (Array.isArray(codes) ? codes : []).map((code) => NO_MATCH_REASONS[code]).filter(Boolean)
  const shown = known.length ? known : [NO_MATCH_REASONS.NO_MATCHING_PROVIDERS]
  const tips = [...new Set(shown.map((r) => r.tip))]
  return (
    <div className="mt-3 rounded-xl border border-dashed border-gray-300 bg-white p-5 text-sm text-gray-700">
      <p className="font-medium text-gray-900">No {label.toLowerCase()} matched.</p>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        {shown.map((r) => <li key={r.label}>{r.label}</li>)}
      </ul>
      <p className="mt-3 text-gray-600">
        <span className="font-medium text-gray-800">Try this: </span>
        {tips.join(' ')}
      </p>
    </div>
  )
}
