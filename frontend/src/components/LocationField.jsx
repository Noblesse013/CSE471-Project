import { useState } from 'react'
import { api } from '../lib/api.js'
import FormField from './FormField.jsx'

// An address with its latitude and longitude (every saved location has all three).
// "Find" looks the address up with GET /api/locations/search (OpenStreetMap) and fills in the
// coordinates; they can also be typed by hand.
// value: { address, area, city, lat, lon } with lat/lon as text. onChange(nextValue).
// errors: { address, lat, lon }.
export default function LocationField({ value, onChange, errors = {} }) {
  const [results, setResults] = useState(null)
  const [searching, setSearching] = useState(false)
  const [searchError, setSearchError] = useState('')

  const set = (field, text) => onChange({ ...value, [field]: text })

  async function search() {
    const query = value.address.trim()
    setSearchError('')
    setResults(null)
    if (query.length < 2) {
      setSearchError('Type the address first, then press Find.')
      return
    }
    setSearching(true)
    try {
      const { data } = await api(`/api/locations/search?q=${encodeURIComponent(query)}&limit=5`)
      setResults(data)
      if (!data.length) setSearchError('No places found. Try a shorter address, or type the coordinates.')
    } catch (error) {
      setSearchError(error.message)
    } finally {
      setSearching(false)
    }
  }

  function choose(place) {
    const { address, area, city, lat, lon } = place.location
    onChange({ address, area, city, lat: String(lat), lon: String(lon) })
    setResults(null)
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-gray-800">Location</legend>
      <div className="flex items-end gap-2">
        <div className="flex-1">
          <FormField
            label="Address" name="address" value={value.address} error={errors.address}
            onChange={(event) => set('address', event.target.value)}
            placeholder="e.g. Road 90, Gulshan 2, Dhaka"
          />
        </div>
        <button
          type="button"
          onClick={search}
          disabled={searching}
          className={`rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-800 hover:bg-gray-50 disabled:opacity-60 ${errors.address ? 'mb-6' : ''}`}
        >
          {searching ? 'Finding…' : 'Find'}
        </button>
      </div>
      {searchError && <p role="status" className="text-sm text-gray-600">{searchError}</p>}
      {results && results.length > 0 && (
        <ul className="divide-y divide-gray-100 rounded-md border border-gray-200" aria-label="Matching places">
          {results.map((place) => (
            <li key={`${place.osmType}-${place.osmId}`}>
              <button type="button" onClick={() => choose(place)} className="block w-full px-3 py-2 text-left text-sm hover:bg-emerald-50">
                {place.displayName}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          label="Latitude" name="lat" type="number" inputMode="decimal" step="any" min="-90" max="90"
          value={value.lat} error={errors.lat} onChange={(event) => set('lat', event.target.value)}
          hint="Filled in by Find, e.g. 23.7925"
        />
        <FormField
          label="Longitude" name="lon" type="number" inputMode="decimal" step="any" min="-180" max="180"
          value={value.lon} error={errors.lon} onChange={(event) => set('lon', event.target.value)}
          hint="Filled in by Find, e.g. 90.4078"
        />
      </div>
    </fieldset>
  )
}
