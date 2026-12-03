import { useState } from 'react'
import FormField from './FormField.jsx'

// Address + latitude + longitude, with a "Use my current location" button. Every place in the app
// is saved this way, so matching (#27) can measure the distance. Used by food posts (#24) and
// food requests (#26).
//   onChange(event) updates one field by its name ('address', 'lat' or 'lon').
//   onLocate(lat, lon) fills both coordinates from the browser.
export default function LocationFields({
  legend, addressLabel, addressPlaceholder, hint, values, errors, onChange, onLocate,
}) {
  const [locating, setLocating] = useState(false)
  const [message, setMessage] = useState('')

  function locateMe() {
    if (!navigator.geolocation) {
      setMessage('This browser cannot find your location. Type the latitude and longitude instead.')
      return
    }
    setLocating(true)
    setMessage('')
    navigator.geolocation.getCurrentPosition(
      (position) => {
        onLocate(position.coords.latitude.toFixed(6), position.coords.longitude.toFixed(6))
        setLocating(false)
      },
      () => {
        setMessage("Couldn't get your location. Type the latitude and longitude instead.")
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  return (
    <fieldset className="space-y-3">
      <legend className="text-sm font-medium text-gray-800">{legend}</legend>
      <FormField
        label={addressLabel} name="address" value={values.address} onChange={onChange} error={errors.address}
        placeholder={addressPlaceholder} maxLength={300}
      />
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
      <button
        type="button"
        onClick={locateMe}
        disabled={locating}
        className="text-sm font-medium text-emerald-700 hover:underline disabled:opacity-60"
      >
        {locating ? 'Finding your location…' : 'Use my current location'}
      </button>
      {message && <p role="alert" className="text-sm text-red-600">{message}</p>}
      <p className="text-xs text-gray-500">{hint}</p>
    </fieldset>
  )
}
