import { useState } from 'react'
import { formatTaka } from '../lib/events.js'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import { MAX_INCLUSIONS, MAX_PACKAGE_PRICE, PRICING_TYPES, packageTotal } from '../lib/providers.js'
import FormField from './FormField.jsx'

const FIELDS = ['name', 'description', 'pricingType', 'price', 'minGuests', 'maxGuests', 'inclusions']
const WHOLE_NUMBER = /^\d+$/

// The same rules the backend checks (#17), so most mistakes show before saving.
// `capacity` is the provider's capacity.maxGuests (null = not set): a package can't promise more.
function validate(values, capacity) {
  const errors = {}
  const name = values.name.trim()
  if (name.length < 2 || name.length > 100) errors.name = 'Package name must be 2 to 100 characters.'
  if (values.description.trim().length > 1000) errors.description = 'Description can be at most 1000 characters.'
  if (!values.pricingType) errors.pricingType = 'Choose per guest or flat price.'
  const price = values.price.trim()
  if (!WHOLE_NUMBER.test(price) || Number(price) > MAX_PACKAGE_PRICE) {
    errors.price = `Enter whole taka from 0 to ${MAX_PACKAGE_PRICE.toLocaleString('en-IN')}, without paisa.`
  }
  const min = values.minGuests.trim()
  const max = values.maxGuests.trim()
  if (!WHOLE_NUMBER.test(min) || Number(min) < 1) errors.minGuests = 'Enter a whole number, at least 1.'
  if (max && (!WHOLE_NUMBER.test(max) || Number(max) < 1)) errors.maxGuests = 'Enter a whole number, or leave it empty for no limit.'
  else if (max && !errors.minGuests && Number(max) < Number(min)) errors.maxGuests = 'Maximum guests can’t be less than the minimum.'
  if (capacity) {
    if (!errors.minGuests && Number(min) > capacity) errors.minGuests = `Your venue holds at most ${capacity} guests.`
    if (!errors.maxGuests && max && Number(max) > capacity) errors.maxGuests = `Your venue holds at most ${capacity} guests.`
  }
  if (!values.inclusions.length) errors.inclusions = 'Add at least one thing the package includes.'
  return errors
}

// The request body: everything when creating; only what changed when editing.
function toBody(values, initial) {
  const body = {
    name: values.name.trim(),
    description: values.description.trim(),
    pricingType: values.pricingType,
    price: Number(values.price.trim()),
    minGuests: Number(values.minGuests.trim()),
    maxGuests: values.maxGuests.trim() ? Number(values.maxGuests.trim()) : null,
    inclusions: values.inclusions,
  }
  if (!initial) return body
  const initialBody = toBody(initial)
  return Object.fromEntries(Object.entries(body).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(initialBody[key])))
}

// Which field a backend error belongs to.
function errorsFromApi(error) {
  if (error.code === 'PACKAGE_NAME_TAKEN') return { name: error.message }
  if (error.code === 'PACKAGE_EXCEEDS_CAPACITY') return { maxGuests: error.message }
  if (error.code === 'VALIDATION_ERROR' && /inclusion/i.test(error.message)) return { inclusions: error.message }
  return fieldErrorFrom(error, FIELDS)
}

// What the package includes, as removable chips plus a box to add more.
function InclusionsField({ value, onChange, error }) {
  const [draft, setDraft] = useState('')
  const [message, setMessage] = useState('')

  function add() {
    const text = draft.trim().replace(/\s+/g, ' ')
    if (!text) return
    if (text.length > 100) return setMessage('Keep each item under 100 characters.')
    if (value.some((item) => item.toLowerCase() === text.toLowerCase())) return setMessage('Already added.')
    if (value.length >= MAX_INCLUSIONS) return setMessage(`A package can have at most ${MAX_INCLUSIONS} items.`)
    onChange([...value, text])
    setDraft('')
    setMessage('')
  }

  const shown = error || message
  return (
    <fieldset aria-describedby={shown ? 'inclusions-error' : 'inclusions-hint'}>
      <legend className="text-sm font-medium text-gray-800">What&apos;s included</legend>
      <p id="inclusions-hint" className="text-xs text-gray-500">For example: Kacchi biryani, Borhani, Stage decoration. At least one.</p>
      {value.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-2" aria-label="Included">
          {value.map((item) => (
            <li key={item} className="flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 py-1 pl-3 pr-1 text-sm text-emerald-900">
              {item}
              <button
                type="button"
                onClick={() => onChange(value.filter((i) => i !== item))}
                aria-label={`Remove ${item}`}
                className="rounded-full px-1.5 text-emerald-700 hover:bg-emerald-100"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="mt-2 flex gap-2">
        <input
          aria-label="Add an item"
          value={draft}
          maxLength={110}
          onChange={(e) => { setDraft(e.target.value); setMessage('') }}
          // Enter adds the item instead of submitting the whole form.
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); add() } }}
          placeholder="Add an item and press Enter"
          className="block w-full rounded-md border border-gray-300 px-3 py-2 text-gray-900 shadow-sm focus:border-emerald-600 focus:outline-none focus:ring-2 focus:ring-emerald-100 disabled:bg-gray-100"
        />
        <button type="button" onClick={add} className="rounded-md border border-gray-300 px-3 text-sm text-gray-700 hover:bg-gray-50">
          Add
        </button>
      </div>
      {shown && <p id="inclusions-error" className="mt-1 text-sm text-red-600">{shown}</p>}
    </fieldset>
  )
}

// The create and edit form for a package. onSubmit(body) saves and may throw an ApiError; its
// message is shown next to the right field when possible. `initialValues` comes from
// packageFormValues() in lib/providers.js; with `editing`, only changed fields are sent.
export default function PackageForm({ initialValues, capacity = null, editing = false, submitLabel, savingLabel, onSubmit, onCancel }) {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)

  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }
  const update = (event) => set(event.target.name, event.target.value)

  async function submit(event) {
    event.preventDefault()
    const found = validate(values, capacity)
    setErrors(found)
    setMessage('')
    if (Object.keys(found).length) return

    const body = toBody(values, editing ? initialValues : null)
    if (editing && Object.keys(body).length === 0) {
      setMessage('Nothing has changed yet.')
      return
    }

    setSaving(true)
    try {
      await onSubmit(body)
    } catch (error) {
      const fieldError = errorsFromApi(error)
      if (fieldError) setErrors(fieldError)
      else setMessage(error.message)
      setSaving(false)
    }
  }

  // A live example, so the vendor sees what hosts will pay.
  const price = WHOLE_NUMBER.test(values.price.trim()) ? Number(values.price.trim()) : null
  const exampleGuests = WHOLE_NUMBER.test(values.minGuests.trim()) && Number(values.minGuests) > 0 ? Number(values.minGuests) : null
  const exampleTotal = price === null ? null : packageTotal({ pricingType: values.pricingType, price }, exampleGuests)

  return (
    <form onSubmit={submit} noValidate>
      {/* Locked while saving: no double "Create", and errors always match what is on screen. */}
      <fieldset disabled={saving} className="space-y-5">
        {message && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</p>}

        <FormField label="Package name" name="name" value={values.name} onChange={update} error={errors.name} maxLength={100} placeholder="e.g. Wedding Gold" />

        <div>
          <label htmlFor="description" className="block text-sm font-medium text-gray-800">Description (optional)</label>
          <textarea
            id="description" name="description" rows={3} maxLength={1000}
            value={values.description} onChange={update}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={errors.description ? 'description-error' : undefined}
            className={`mt-1 block w-full rounded-md border px-3 py-2 text-gray-900 shadow-sm focus:outline-none focus:ring-2 disabled:bg-gray-100 ${
              errors.description ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
            }`}
          />
          {errors.description && <p id="description-error" className="mt-1 text-sm text-red-600">{errors.description}</p>}
        </div>

        <fieldset aria-describedby={errors.pricingType ? 'pricingType-error' : undefined}>
          <legend className="text-sm font-medium text-gray-800">How is it priced?</legend>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            {PRICING_TYPES.map((type) => (
              <label
                key={type.value}
                className={`flex cursor-pointer gap-3 rounded-md border p-3 text-sm ${
                  values.pricingType === type.value ? 'border-emerald-600 bg-emerald-50' : 'border-gray-300'
                }`}
              >
                <input type="radio" name="pricingType" value={type.value} checked={values.pricingType === type.value} onChange={update} className="mt-1" />
                <span>
                  <span className="block font-medium text-gray-900">{type.label}</span>
                  <span className="text-gray-600">{type.description}</span>
                </span>
              </label>
            ))}
          </div>
          {errors.pricingType && <p id="pricingType-error" className="mt-1 text-sm text-red-600">{errors.pricingType}</p>}
        </fieldset>

        <FormField
          label={values.pricingType === 'per_guest' ? 'Price per guest (৳)' : 'Price (৳)'}
          name="price" type="number" inputMode="numeric" min={0} max={MAX_PACKAGE_PRICE} step={1}
          value={values.price} onChange={update} error={errors.price}
          hint={exampleTotal !== null
            ? values.pricingType === 'per_guest'
              ? `${exampleGuests} guests = ${formatTaka(exampleTotal)}`
              : `${formatTaka(exampleTotal)} for the whole event`
            : 'Whole taka (BDT).'}
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Minimum guests" name="minGuests" type="number" inputMode="numeric" min={1} step={1}
            value={values.minGuests} onChange={update} error={errors.minGuests}
          />
          <FormField
            label="Maximum guests" name="maxGuests" type="number" inputMode="numeric" min={1} step={1}
            value={values.maxGuests} onChange={update} error={errors.maxGuests}
            hint={capacity ? `Empty = up to your venue’s ${capacity} guests.` : 'Leave empty for no limit.'}
          />
        </div>

        <InclusionsField value={values.inclusions} onChange={(inclusions) => set('inclusions', inclusions)} error={errors.inclusions} />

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
