import { useState } from 'react'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import { PROVIDER_CATEGORIES } from '../lib/providers.js'
import FormField from './FormField.jsx'
import LocationField from './LocationField.jsx'

const FIELDS = ['name', 'category', 'description', 'email', 'phone', 'location']
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// The same rules the backend checks, so most mistakes show before saving.
function validate(values) {
  const errors = {}
  const name = values.name.trim()
  if (name.length < 2 || name.length > 100) errors.name = 'Business name must be 2 to 100 characters.'
  if (!values.category) errors.category = 'Choose what kind of business you are.'
  if (values.description.trim().length > 2000) errors.description = 'Description can be at most 2000 characters.'
  const email = values.email.trim()
  if (!EMAIL_PATTERN.test(email) || email.length > 200) errors.email = 'Enter a valid email address.'
  if (values.phone.trim().length > 30) errors.phone = 'Phone can be at most 30 characters.'

  const { address, lat, lon } = values.location
  const location = {}
  if (!address.trim()) location.address = 'Enter the address.'
  else if (address.trim().length > 300) location.address = 'Address can be at most 300 characters.'
  if (lat === '' || !Number.isFinite(Number(lat)) || Math.abs(Number(lat)) > 90) location.lat = 'Enter a latitude from -90 to 90, or press Find.'
  if (lon === '' || !Number.isFinite(Number(lon)) || Math.abs(Number(lon)) > 180) location.lon = 'Enter a longitude from -180 to 180, or press Find.'
  if (Object.keys(location).length) errors.location = location
  return errors
}

// The request body: everything when creating; only what changed when editing (category never changes).
function toBody(values, initial) {
  const body = {
    name: values.name.trim(),
    category: values.category,
    description: values.description.trim(),
    email: values.email.trim(),
    phone: values.phone.trim(),
    location: {
      address: values.location.address.trim(),
      area: values.location.area.trim(),
      city: values.location.city.trim(),
      lat: Number(values.location.lat),
      lon: Number(values.location.lon),
    },
  }
  if (!initial) return body
  delete body.category
  const initialBody = toBody(initial)
  return Object.fromEntries(Object.entries(body).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(initialBody[key])))
}

// The create and edit form for a vendor profile. onSubmit(body) saves and may throw an ApiError;
// its message is shown next to the right field when possible. `initialValues` comes from
// providerFormValues() in lib/providers.js; with `editing`, only changed fields are sent.
export default function ProviderForm({ initialValues, editing = false, submitLabel, savingLabel, onSubmit, onCancel }) {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const initial = editing ? initialValues : null

  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }
  const update = (event) => set(event.target.name, event.target.value)

  async function submit(event) {
    event.preventDefault()
    const found = validate(values)
    setErrors(found)
    setMessage('')
    if (Object.keys(found).length) return

    const body = toBody(values, initial)
    if (editing && Object.keys(body).length === 0) {
      setMessage('Nothing has changed yet.')
      return
    }

    setSaving(true)
    try {
      await onSubmit(body)
    } catch (error) {
      if (error.code === 'PROVIDER_EMAIL_TAKEN') setErrors({ email: error.message })
      else {
        const fieldError = fieldErrorFrom(error, FIELDS)
        // Location problems are shown under the address.
        if (fieldError && fieldError.location) setErrors({ location: { address: fieldError.location } })
        else if (fieldError) setErrors(fieldError)
        else setMessage(error.message)
      }
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {/* Locked while saving: no double "Create", and errors always match what is on screen. */}
      <fieldset disabled={saving} className="space-y-5">
        {message && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}

        <FormField label="Business name" name="name" value={values.name} onChange={update} error={errors.name} placeholder="e.g. Shahi Dawat Caterers" />

        <fieldset aria-describedby={errors.category ? 'category-error' : undefined}>
          <legend className="text-sm font-medium text-gray-800">Type of business</legend>
          {editing && <p className="text-xs text-gray-500">The type can&apos;t be changed after the profile is created.</p>}
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {PROVIDER_CATEGORIES.map((category) => (
              <label
                key={category.value}
                className={`flex cursor-pointer gap-3 rounded-md border p-3 text-sm ${
                  values.category === category.value ? 'border-emerald-600 bg-emerald-50' : 'border-gray-300'
                } ${editing ? 'cursor-not-allowed opacity-70' : ''}`}
              >
                <input
                  type="radio" name="category" value={category.value}
                  checked={values.category === category.value} onChange={update}
                  disabled={editing} className="mt-1"
                />
                <span>
                  <span className="block font-medium text-gray-900">{category.label}</span>
                  <span className="text-gray-600">{category.description}</span>
                </span>
              </label>
            ))}
          </div>
          {errors.category && <p id="category-error" className="mt-1 text-sm text-red-600">{errors.category}</p>}
        </fieldset>

        <div>
          <label htmlFor="description" className="block text-sm font-medium text-gray-800">Description</label>
          <textarea
            id="description" name="description" rows={4} maxLength={2000}
            value={values.description} onChange={update}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={errors.description ? 'description-error' : 'description-hint'}
            placeholder="What you offer, your speciality, the events you do best."
            className={`mt-1 block w-full rounded-md border px-3 py-2 text-gray-900 shadow-sm focus:outline-none focus:ring-2 disabled:bg-gray-100 ${
              errors.description ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
            }`}
          />
          {errors.description
            ? <p id="description-error" className="mt-1 text-sm text-red-600">{errors.description}</p>
            : <p id="description-hint" className="mt-1 text-xs text-gray-500">{values.description.length}/2000</p>}
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Contact email" name="email" type="email" autoComplete="email"
            value={values.email} onChange={update} error={errors.email}
            hint="Shown to hosts. It can differ from your login email."
          />
          <FormField
            label="Phone (optional)" name="phone" type="tel" autoComplete="tel"
            value={values.phone} onChange={update} error={errors.phone} placeholder="+8801…"
          />
        </div>

        <LocationField value={values.location} onChange={(location) => set('location', location)} errors={errors.location} />

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onCancel} className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50">
            Cancel
          </button>
          <button
            type="submit"
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? savingLabel : submitLabel}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
