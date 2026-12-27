import { useState } from 'react'
import { useDietaryTags } from '../lib/dietaryTags.js'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import { formatDhaka, fromDhakaInput, toDhakaInput } from '../lib/events.js'
import { newClientRequestId, quantityError, useFoodUnits, useFormValues } from '../lib/food.js'
import { locationErrors } from '../lib/location.js'
import ConfirmDialog from './ConfirmDialog.jsx'
import DietaryTagPicker from './DietaryTagPicker.jsx'
import FormField from './FormField.jsx'
import LocationFields from './LocationFields.jsx'
import QuantityFields from './QuantityFields.jsx'
import SelectField from './SelectField.jsx'
import TextAreaField from './TextAreaField.jsx'

const MAX_PICKUP_WINDOW_HOURS = 72
const HOUR = 60 * 60 * 1000
const FIELDS = [
  'title', 'description', 'quantity', 'unit', 'dietaryTags', 'address', 'lat', 'lon',
  'pickupStart', 'pickupEnd', 'eventId',
]

function emptyValues(eventId = '', prefill = null) {
  const values = {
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
  if (!prefill) return values
  // Filled in from an event's leftovers helper (lib/leftovers.js prefillFrom); all still editable.
  return {
    ...values,
    ...prefill,
    pickupStart: prefill.pickupStart ? toDhakaInput(prefill.pickupStart) : '',
    pickupEnd: prefill.pickupEnd ? toDhakaInput(prefill.pickupEnd) : '',
  }
}

// An existing post as form values (for editing).
function valuesFrom(listing) {
  return {
    title: listing.title,
    description: listing.description || '',
    quantity: String(listing.quantity),
    unit: listing.unit,
    dietaryTags: listing.dietaryTags || [],
    address: listing.pickupLocation.address,
    lat: String(listing.pickupLocation.lat),
    lon: String(listing.pickupLocation.lon),
    pickupStart: toDhakaInput(listing.pickupStart),
    pickupEnd: toDhakaInput(listing.pickupEnd),
    eventId: '',
  }
}

// The same rules the backend checks, so most mistakes show before posting.
function validate(values, units, requiresEvent) {
  const errors = {}
  const title = values.title.trim()
  if (title.length < 2 || title.length > 100) errors.title = 'Title must be 2 to 100 characters.'
  if (values.description.trim().length > 500) errors.description = 'Description must be at most 500 characters.'

  const quantity = quantityError(values, units, 'how much food there is')
  if (quantity) errors.quantity = quantity
  if (!values.unit) errors.unit = 'Choose a unit.'

  Object.assign(errors, locationErrors(values))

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

// The "post surplus food" form. A host also picks which of their completed events the food is
// left over from; the backend refuses any other event.
// With `listing` it edits that post instead: filled in, no event choice (it can't change) and no
// duplicate check. onSubmit(body) saves and may throw an ApiError.
export default function FoodListingForm({
  listing = null, requiresEvent: needsEvent = false, hostEvents = null, hostEventsError = '', initialEventId = '', prefill = null,
  submitLabel = 'Post food', savingLabel = 'Posting…', onSubmit, onCancel,
}) {
  const editing = Boolean(listing)
  const requiresEvent = needsEvent && !editing
  const { values, errors, setErrors, set, update, locate } =
    useFormValues(() => (editing ? valuesFrom(listing) : emptyValues(initialEventId, prefill)))
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  const [earliest] = useState(() => toDhakaInput(new Date()))
  // One id per form, reused on retries so the backend can spot a double-click.
  const [clientRequestId] = useState(() => newClientRequestId())
  const [duplicate, setDuplicate] = useState(null)
  const [pendingBody, setPendingBody] = useState(null)
  const [postingAnyway, setPostingAnyway] = useState(false)
  const diets = useDietaryTags()
  const { units, error: unitsError } = useFoodUnits()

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

    await save(editing ? toBody(values) : { ...toBody(values), clientRequestId })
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
          <div role="alert" className="alert alert-error">{message.text}</div>
        )}

        <FormField
          label="What food is it?" name="title" value={values.title} onChange={update} error={errors.title}
          maxLength={100}
        />

        <TextAreaField
          label="Description (optional)" name="description" rows={3} maxLength={500}
          value={values.description} onChange={update} error={errors.description}
          hint="Up to 500 characters. Say how it is packed and anything a collector should know."
        />

        <QuantityFields
          label="How much?" values={values} errors={errors} onChange={update} units={units} unitsError={unitsError}
        />

        <DietaryTagPicker
          legend="Dietary tags (optional)"
          hint="Tick the diets this food fits, so it can be matched with people who need it."
          tags={diets.tags}
          loadError={diets.error}
          selected={values.dietaryTags}
          onSelectedChange={(keys) => set('dietaryTags', keys)}
          error={errors.dietaryTags}
        />

        <LocationFields
          legend="Where and when can it be picked up?"
          addressLabel="Pickup address"
          hint="The map point lets coordinators see how far away the food is."
          values={values}
          errors={errors}
          onChange={update}
          onLocate={locate}
        />

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Pickup starts (Dhaka time)" name="pickupStart" type="datetime-local"
            value={values.pickupStart} onChange={update} error={errors.pickupStart} min={editing ? undefined : earliest}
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
              <p role="alert" className="alert alert-error">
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
              <p className="alert alert-warn mt-2">
                None of your events are completed yet. You can share leftovers after an event is marked completed.
              </p>
            )}
          </div>
        )}

        <div className="flex justify-end gap-3 pt-2">
          <button
            type="button"
            onClick={onCancel}
            className="btn btn-secondary"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="btn btn-primary"
          >
            {saving ? savingLabel : submitLabel}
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
