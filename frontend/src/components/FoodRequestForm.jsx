import { useState } from 'react'
import { useDietaryTags } from '../lib/dietaryTags.js'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import { fromDhakaInput, toDhakaInput } from '../lib/events.js'
import { MAX_REQUEST_DEADLINE_DAYS, unitTakesDecimals, useFoodUnits } from '../lib/food.js'
import { locationErrors } from '../lib/location.js'
import DietaryTagPicker from './DietaryTagPicker.jsx'
import FormField from './FormField.jsx'
import LocationFields from './LocationFields.jsx'
import SelectField from './SelectField.jsx'

const MAX_QUANTITY = 10000
const DAY = 24 * 60 * 60 * 1000
const FIELDS = ['quantity', 'unit', 'dietaryNeeds', 'address', 'lat', 'lon', 'deadline', 'peopleToServe', 'notes']

// What the form holds (all text, as inputs give it) for a request from the API, or for a new one.
function formValues(request) {
  if (!request) {
    return {
      quantity: '', unit: 'kg', dietaryNeeds: [], address: '', lat: '', lon: '',
      deadline: '', peopleToServe: '', notes: '',
    }
  }
  return {
    quantity: String(request.quantity),
    unit: request.unit,
    dietaryNeeds: [...request.dietaryNeeds],
    address: request.location.address,
    lat: String(request.location.lat),
    lon: String(request.location.lon),
    deadline: toDhakaInput(request.deadline),
    peopleToServe: request.peopleToServe ? String(request.peopleToServe) : '',
    notes: request.notes || '',
  }
}

// The same rules the backend checks, so most mistakes show before sending.
function validate(values, units) {
  const errors = {}
  const quantity = Number(values.quantity)
  if (!values.quantity.trim() || !Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
    errors.quantity = `Enter how much food you need: more than 0, up to ${MAX_QUANTITY}.`
  } else if (units && !unitTakesDecimals(values.unit, units) && !Number.isInteger(quantity)) {
    errors.quantity = 'Use a whole number for this unit.'
  }
  if (!values.unit) errors.unit = 'Choose a unit.'

  Object.assign(errors, locationErrors(values))

  if (!values.deadline) errors.deadline = 'Choose when you need the food by.'
  else {
    const deadline = new Date(fromDhakaInput(values.deadline))
    if (deadline <= new Date()) errors.deadline = 'The deadline must be in the future.'
    else if (deadline - Date.now() > MAX_REQUEST_DEADLINE_DAYS * DAY) {
      errors.deadline = `The deadline can be at most ${MAX_REQUEST_DEADLINE_DAYS} days from now.`
    }
  }

  if (values.peopleToServe.trim()) {
    const people = Number(values.peopleToServe)
    if (!Number.isInteger(people) || people < 1) errors.peopleToServe = 'Enter a whole number of people, or leave it empty.'
  }
  if (values.notes.trim().length > 500) errors.notes = 'Notes must be at most 500 characters.'
  return errors
}

function toBody(values) {
  return {
    quantity: Number(values.quantity),
    unit: values.unit,
    dietaryNeeds: values.dietaryNeeds,
    location: { address: values.address.trim(), lat: Number(values.lat), lon: Number(values.lon) },
    deadline: fromDhakaInput(values.deadline),
    peopleToServe: values.peopleToServe.trim() ? Number(values.peopleToServe) : null,
    notes: values.notes.trim(),
  }
}

// The "request food" form (#26), for creating and editing. Laid out like the coordinator
// screens in the Figma mockups: the form on the left, `aside` (a context card) on the right,
// and the buttons in a row underneath.
// onSubmit(body) saves and may throw an ApiError.
export default function FoodRequestForm({ request = null, aside = null, submitLabel, savingLabel, onSubmit, onCancel }) {
  const [values, setValues] = useState(() => formValues(request))
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState('')
  const [saving, setSaving] = useState(false)
  const [earliest] = useState(() => toDhakaInput(new Date()))
  const diets = useDietaryTags()
  const { units, error: unitsError } = useFoodUnits()

  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }
  const update = (event) => set(event.target.name, event.target.value)

  async function submit(event) {
    event.preventDefault()
    const found = validate(values, units)
    setErrors(found)
    setMessage('')
    if (Object.keys(found).length) return

    setSaving(true)
    try {
      await onSubmit(toBody(values))
    } catch (error) {
      // "location: lat must be …" is about the lat field.
      const text = String(error.message).replace(/^location: /, '')
      const fieldError = fieldErrorFrom({ code: error.code, message: text }, FIELDS)
      if (fieldError) setErrors(fieldError)
      else setMessage(error.message)
      setSaving(false)
    }
  }

  const unitLabel = (units && units.find((item) => item.unit === values.unit)?.label) || values.unit

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving}>
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_18rem]">
          <div className="space-y-6">
            <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
              <h2 className="text-lg font-semibold text-gray-900">What food do you need?</h2>
              <p className="mt-1 text-sm text-gray-600">
                Donors&apos; food is matched to this by diet, amount, distance and time.
              </p>
              {message && (
                <div role="alert" className="mt-4 rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message}</div>
              )}

              <div className="mt-5 space-y-5">
                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField
                    label="How much? · required" name="quantity" type="number" inputMode="decimal" min="0" step="any"
                    value={values.quantity} onChange={update} error={errors.quantity}
                  />
                  <SelectField
                    label="Unit" name="unit" value={values.unit} onChange={update} error={errors.unit}
                    options={(units || []).map((item) => ({ value: item.unit, label: item.label }))}
                    disabled={!units}
                  />
                </div>
                {unitsError && <p className="text-sm text-red-600">Couldn&apos;t load the units: {unitsError.message}</p>}
                {units && !unitTakesDecimals(values.unit, units) && (
                  <p className="-mt-3 text-xs text-gray-500">{unitLabel} is counted in whole numbers.</p>
                )}

                <DietaryTagPicker
                  legend="Dietary needs"
                  hint="Only food that has every diet you tick will be suggested. Leave all empty if anything is fine."
                  tags={diets.tags}
                  loadError={diets.error}
                  selected={values.dietaryNeeds}
                  onSelectedChange={(keys) => set('dietaryNeeds', keys)}
                  error={errors.dietaryNeeds}
                />

                <div className="grid gap-5 sm:grid-cols-2">
                  <FormField
                    label="Needed by (Dhaka time) · required" name="deadline" type="datetime-local"
                    value={values.deadline} onChange={update} error={errors.deadline} min={earliest}
                  />
                  <FormField
                    label="People to serve (optional)" name="peopleToServe" type="number" inputMode="numeric" min="1" step="1"
                    value={values.peopleToServe} onChange={update} error={errors.peopleToServe}
                  />
                </div>

                <div>
                  <label htmlFor="notes" className="block text-sm font-medium text-gray-800">Notes (optional)</label>
                  <textarea
                    id="notes"
                    name="notes"
                    rows={3}
                    maxLength={500}
                    value={values.notes}
                    onChange={update}
                    aria-invalid={Boolean(errors.notes)}
                    aria-describedby={errors.notes ? 'notes-error' : undefined}
                    placeholder="e.g. Lunch for the children, we can collect from Mirpur"
                    className={`mt-1 block w-full rounded-md border px-3 py-2 text-gray-900 shadow-sm focus:outline-none focus:ring-2 disabled:bg-gray-100 ${
                      errors.notes ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
                    }`}
                  />
                  {errors.notes && <p id="notes-error" className="mt-1 text-sm text-red-600">{errors.notes}</p>}
                </div>
              </div>
            </section>

            <section className="rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
              <LocationFields
                legend="Where should the food go?"
                addressLabel="Delivery or pickup address · required"
                addressPlaceholder="e.g. Road 3, Mirpur 10, Dhaka"
                hint="Latitude and longitude are used to suggest food close to you. The examples are Gulshan, Dhaka."
                values={values}
                errors={errors}
                onChange={update}
                onLocate={(lat, lon) => {
                  setValues((current) => ({ ...current, lat, lon }))
                  setErrors((current) => ({ ...current, lat: undefined, lon: undefined }))
                }}
              />
            </section>

            <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              <p className="font-medium">You can edit or cancel only while it&apos;s waiting</p>
              <p className="mt-1">Once food is reserved for this request, it is locked so the reservation stays correct.</p>
            </div>
          </div>

          {aside && <aside className="space-y-4">{aside}</aside>}
        </div>

        <div className="mt-6 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-gray-300 bg-white px-5 py-2.5 text-sm font-medium text-emerald-800 hover:bg-gray-50"
          >
            Back to requests
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? savingLabel : submitLabel}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
