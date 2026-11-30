import { useState } from 'react'
import { useDietaryTags } from '../lib/dietaryTags.js'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import { formatDhaka, fromDhakaInput, toDhakaInput } from '../lib/events.js'
import { newClientRequestId, unitTakesDecimals, useFoodUnits } from '../lib/food.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import DietaryTagPicker from './DietaryTagPicker.jsx'
import FormField from './FormField.jsx'
import SelectField from './SelectField.jsx'

const MAX_QUANTITY = 10000
const MAX_PICKUP_WINDOW_HOURS = 72
const HOUR = 60 * 60 * 1000
const FIELDS = [
  'title', 'description', 'quantity', 'unit', 'dietaryTags', 'address', 'lat', 'lon',
  'pickupStart', 'pickupEnd', 'eventId',
]

function emptyValues(eventId = '') {
  return {
    title: '',
    description: '',
    quantity: '',
    unit: 'kg',
    dietaryTags: [],
    address: '',
    lat: '',
    lon: '',
    pickupStart: '',
    pickupEnd: '',
    eventId,
  }
}

// The same rules the backend checks, so most mistakes show before posting.
function validate(values, units, requiresEvent) {
  const errors = {}
  const title = values.title.trim()
  if (title.length < 2 || title.length > 100) errors.title = 'Title must be 2 to 100 characters.'
  if (values.description.trim().length > 500) errors.description = 'Description must be at most 500 characters.'

  const quantity = Number(values.quantity)
  if (!values.quantity.trim() || !Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_QUANTITY) {
    errors.quantity = `Enter how much food there is: more than 0, up to ${MAX_QUANTITY}.`
  } else if (units && !unitTakesDecimals(values.unit, units) && !Number.isInteger(quantity)) {
    errors.quantity = 'Use a whole number for this unit.'
  }
  if (!values.unit) errors.unit = 'Choose a unit.'

  const address = values.address.trim()
  if (address.length < 5 || address.length > 300) errors.address = 'Address must be 5 to 300 characters.'
  const lat = Number(values.lat)
  if (!values.lat.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.lat = 'Latitude must be a number from -90 to 90.'
  }
  const lon = Number(values.lon)
  if (!values.lon.trim() || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    errors.lon = 'Longitude must be a number from -180 to 180.'
  }

  if (!values.pickupStart) errors.pickupStart = 'Choose when pickup starts.'
  if (!values.pickupEnd) errors.pickupEnd = 'Choose when pickup ends.'
  if (values.pickupStart && values.pickupEnd) {
    const start = new Date(fromDhakaInput(values.pickupStart))
    const end = new Date(fromDhakaInput(values.pickupEnd))
    if (end <= start) errors.pickupEnd = 'Pickup must end after it starts.'
    else if (end <= new Date()) errors.pickupEnd = 'Pickup must end in the future.'
    else if (end - start > MAX_PICKUP_WINDOW_HOURS * HOUR) {
      errors.pickupEnd = `Pickup can last at most ${MAX_PICKUP_WINDOW_HOURS} hours, so the food stays fresh.`
    }
  }

  if (requiresEvent && !values.eventId) errors.eventId = 'Choose the event the food is left over from.'
  return errors
}

function toBody(values) {
  const body = {
    title: values.title.trim(),
    description: values.description.trim(),
    quantity: Number(values.quantity),
    unit: values.unit,
    dietaryTags: values.dietaryTags,
    pickupLocation: { address: values.address.trim(), lat: Number(values.lat), lon: Number(values.lon) },
    pickupStart: fromDhakaInput(values.pickupStart),
    pickupEnd: fromDhakaInput(values.pickupEnd),
  }
  if (values.eventId) body.eventId = values.eventId
  return body
}

// The "post surplus food" form (#24). A host also picks which of their completed events the
// food is left over from; the backend refuses any other event (#23).
// onSubmit(body) saves and may throw an ApiError.
export default function FoodListingForm({
  requiresEvent = false, hostEvents = null, hostEventsError = '', initialEventId = '', onSubmit, onCancel,
}) {
  const [values, setValues] = useState(() => emptyValues(initialEventId))
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  const [locating, setLocating] = useState(false)
  const [earliest] = useState(() => toDhakaInput(new Date()))
  // #25 One id per form, reused on retries so the backend can spot a double-click.
  const [clientRequestId] = useState(() => newClientRequestId())
  const [duplicate, setDuplicate] = useState(null)
  const [pendingBody, setPendingBody] = useState(null)
  const [postingAnyway, setPostingAnyway] = useState(false)
  const diets = useDietaryTags()
  const { units, error: unitsError } = useFoodUnits()

  const unitLabel = (units && units.find((item) => item.unit === values.unit)?.label) || values.unit

  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }
  const update = (event) => set(event.target.name, event.target.value)

  function locateMe() {
    if (!navigator.geolocation) {
      setMessage({ text: 'This browser cannot find your location. Type the latitude and longitude instead.' })
      return
    }
    setLocating(true)
    setMessage(null)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setValues((current) => ({
          ...current,
          lat: position.coords.latitude.toFixed(6),
          lon: position.coords.longitude.toFixed(6),
        }))
        setErrors((current) => ({ ...current, lat: undefined, lon: undefined }))
        setLocating(false)
      },
      () => {
        setMessage({ text: "Couldn't get your location. Type the latitude and longitude instead." })
        setLocating(false)
      },
      { enableHighAccuracy: true, timeout: 10000 },
    )
  }

  function showError(error) {
    const fieldError = fieldErrorFrom(error, FIELDS)
    if (fieldError) setErrors(fieldError)
    else if (['EVENT_REQUIRED', 'EVENT_NOT_COMPLETED', 'NOT_YOUR_EVENT', 'EVENT_NOT_FOUND'].includes(error.code)) {
      setErrors({ eventId: error.message })
    } else {
      setMessage({ text: error.message })
    }
  }

  async function save(body) {
    setSaving(true)
    try {
      await onSubmit(body)
    } catch (error) {
      if (error.code === 'DUPLICATE_LISTING') {
        setDuplicate({ message: error.message, listing: error.details?.duplicate || null })
        setPendingBody(body)
      } else {
        showError(error)
      }
    } finally {
      setSaving(false)
    }
  }

  async function submit(event) {
    event.preventDefault()
    const found = validate(values, units, requiresEvent)
    setErrors(found)
    setMessage(null)
    if (Object.keys(found).length) return

    await save({ ...toBody(values), clientRequestId })
  }

  async function postAnyway() {
    if (!pendingBody) return
    setPostingAnyway(true)
    try {
      await onSubmit({ ...pendingBody, confirmDuplicate: true })
    } catch (error) {
      setDuplicate(null)
      setPendingBody(null)
      showError(error)
    } finally {
      setPostingAnyway(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      <fieldset disabled={saving} className="space-y-5">
        {message && (
          <div role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">{message.text}</div>
        )}

        <FormField
          label="What food is it?" name="title" value={values.title} onChange={update} error={errors.title}
          placeholder="e.g. Rice and beef curry" maxLength={100}
        />

        <div>
          <label htmlFor="description" className="block text-sm font-medium text-gray-800">Description (optional)</label>
          <textarea
            id="description"
            name="description"
            rows={3}
            maxLength={500}
            value={values.description}
            onChange={update}
            aria-invalid={Boolean(errors.description)}
            aria-describedby={errors.description ? 'description-error' : 'description-hint'}
            placeholder="Cooked today, packed in foil trays…"
            className={`mt-1 block w-full rounded-md border px-3 py-2 text-gray-900 shadow-sm focus:outline-none focus:ring-2 disabled:bg-gray-100 ${
              errors.description ? 'border-red-500 focus:ring-red-200' : 'border-gray-300 focus:border-emerald-600 focus:ring-emerald-100'
            }`}
          />
          {!errors.description && <p id="description-hint" className="mt-1 text-xs text-gray-500">Up to 500 characters. Say how it is packed and anything a collector should know.</p>}
          {errors.description && <p id="description-error" className="mt-1 text-sm text-red-600">{errors.description}</p>}
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="How much?" name="quantity" type="number" inputMode="decimal" min="0" step="any"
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
          legend="Dietary tags (optional)"
          hint="Tick the diets this food fits, so it can be matched with people who need it."
          tags={diets.tags}
          loadError={diets.error}
          selected={values.dietaryTags}
          onSelectedChange={(keys) => set('dietaryTags', keys)}
          error={errors.dietaryTags}
        />

        <fieldset className="space-y-3">
          <legend className="text-sm font-medium text-gray-800">Where and when can it be picked up?</legend>
          <FormField
            label="Pickup address" name="address" value={values.address} onChange={update} error={errors.address}
            placeholder="e.g. House 12, Road 5, Gulshan, Dhaka" maxLength={300}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            <FormField
              label="Latitude" name="lat" type="number" inputMode="decimal" step="any"
              value={values.lat} onChange={update} error={errors.lat} placeholder="23.7925"
            />
            <FormField
              label="Longitude" name="lon" type="number" inputMode="decimal" step="any"
              value={values.lon} onChange={update} error={errors.lon} placeholder="90.4078"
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
          <p className="text-xs text-gray-500">
            Latitude and longitude let coordinators see how far away the food is. The examples are Gulshan, Dhaka.
          </p>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Pickup starts (Dhaka time)" name="pickupStart" type="datetime-local"
            value={values.pickupStart} onChange={update} error={errors.pickupStart} min={earliest}
          />
          <FormField
            label="Pickup ends (Dhaka time)" name="pickupEnd" type="datetime-local"
            value={values.pickupEnd} onChange={update} error={errors.pickupEnd}
            min={values.pickupStart || earliest}
          />
        </div>

        {requiresEvent && (
          <div>
            {hostEventsError ? (
              <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700">
                Couldn&apos;t load your completed events: {hostEventsError}
              </p>
            ) : hostEvents === null ? (
              <p className="text-sm text-gray-500">Loading your completed events…</p>
            ) : (
              <SelectField
                label="Which event is the food from?" name="eventId" value={values.eventId} onChange={update}
                error={errors.eventId} options={hostEvents.map((event) => ({ value: event._id, label: event.title }))}
                placeholder="Choose a completed event…"
              />
            )}
            {hostEvents && hostEvents.length === 0 && (
              <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-900">
                None of your events are completed yet. You can share leftovers after an event is marked completed.
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-md bg-emerald-700 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {saving ? 'Posting…' : 'Post food'}
          </button>
        </div>
      </fieldset>

      <ConfirmDialog
        open={Boolean(duplicate)}
        title="Looks like a duplicate"
        confirmLabel="Post anyway"
        cancelLabel="Cancel"
        busy={postingAnyway}
        onConfirm={postAnyway}
        onCancel={() => {
          setDuplicate(null)
          setPendingBody(null)
        }}
      >
        <p>{duplicate?.message}</p>
        {duplicate?.listing && (
          <div className="rounded-md border border-gray-200 bg-gray-50 p-3">
            <p className="font-medium text-gray-900">{duplicate.listing.title}</p>
            <p className="mt-1">
              {duplicate.listing.quantity} {duplicate.listing.unit} ·{' '}
              {formatDhaka(duplicate.listing.pickupStart, { dateStyle: 'medium', timeStyle: 'short' })} –{' '}
              {formatDhaka(duplicate.listing.pickupEnd, { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
            <p className="mt-1 text-gray-500">
              Posted {formatDhaka(duplicate.listing.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}
            </p>
          </div>
        )}
      </ConfirmDialog>
    </form>
  )
}
