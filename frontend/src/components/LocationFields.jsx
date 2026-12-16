import { useState } from 'react'
import { api } from '../lib/api.js'
import FormField from './FormField.jsx'

// An address plus its map point (latitude and longitude), which matching (#27) needs to measure
// the distance. Used by food posts (#24) and food requests (#26).
// People rarely know coordinates, so the point is set by "Find on map" (OpenStreetMap search
// through GET /api/locations/search) or "Use my location" (the browser). The two number boxes are
// only shown when the form reports a problem with them, as a last way to set the point.
//   onChange(event) updates one field by its name ('address', 'lat' or 'lon').
//   onLocate(lat, lon) fills both coordinates.
export default function LocationFields({
  legend, addressLabel, addressPlaceholder, hint, values, errors, onChange, onLocate,
}) {
  const [locating, setLocating] = useState(false)
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState(null)
  const [message, setMessage] = useState('')
  // Where the point came from, for the confirmation line.
  const [source, setSource] = useState('')

  const hasPoint = String(values.lat ?? '').trim() !== '' && String(values.lon ?? '').trim() !== ''
  const coordinateError = Boolean(errors.lat || errors.lon)

  function locateMe() {
    setResults(null)
    if (!navigator.geolocation) {
      setMessage('This browser cannot share your location. Use "Find on map" instead.')
      return
    }
    setLocating(true)
    setMessage('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        onLocate(position.coords.latitude.toFixed(6), position.coords.longitude.toFixed(6))
        setSource('your device')
        setLocating(false)
      },
      () => {
        setMessage('Couldn’t get your location. Use "Find on map" instead.')
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  async function findOnMap() {
    const query = String(values.address || '').trim()
    setMessage('')
    setResults(null)
    if (query.length < 2) {
      setMessage('Type the address first, then press "Find on map".')
      return
    }
    setSearching(true)
    try {
      const { data } = await api(`/api/locations/search?q=${encodeURIComponent(query)}&limit=5`)
      if (!data.length) setMessage('No places found. Try a shorter address, like the area and city.')
      else setResults(data)
    } catch (error) {
      setMessage(error.message)
    } finally {
      setSearching(false)
    }
  }

  function choose(place) {
    const { lat, lon } = place.location
    onLocate(String(lat), String(lon))
    setSource(place.displayName)
    setResults(null)
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-gray-800">{legend}</legend>
      <FormField
        label={addressLabel} name="address" value={values.address} onChange={onChange} error={errors.address}
        placeholder={addressPlaceholder} maxLength={300}
      />

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={findOnMap}
          disabled={searching}
          className="rounded-md border border-emerald-700 px-3 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-50 disabled:opacity-60"
        >
          {searching ? 'Finding…' : 'Find on map'}
        </button>
        <button
          type="button"
          onClick={locateMe}
          disabled={locating}
          className="rounded-md border border-gray-300 px-3 py-2 text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:opacity-60"
        >
          {locating ? 'Finding your location…' : 'Use my location'}
        </button>
      </div>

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

      {message && <p role="status" className="text-sm text-gray-700">{message}</p>}

      {hasPoint && !coordinateError && (
        <p role="status" className="rounded-md bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          <span aria-hidden="true">📍 </span>
          <span className="font-semibold">Location set</span>
          {source ? <> from {source}</> : null}
          <span className="text-emerald-800"> · {Number(values.lat).toFixed(4)}, {Number(values.lon).toFixed(4)}</span>
        </p>
      )}

      {coordinateError && (
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Latitude" name="lat" type="number" inputMode="decimal" step="any"
            value={values.lat} onChange={onChange} error={errors.lat} placeholder="23.7925"
          />
          <FormField
            label="Longitude" name="lon" type="number" inputMode="decimal" step="any"
            value={values.lon} onChange={onChange} error={errors.lon} placeholder="90.4078"
          />
        </div>
      )}
      {hint && <p className="text-xs text-gray-500">{hint}</p>}
    </fieldset>
  )
}
