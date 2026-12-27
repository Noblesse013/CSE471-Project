import { useState } from 'react'
import { useDietaryTags } from '../lib/dietaryTags.js'
import { fieldErrorFrom } from '../lib/fieldErrors.js'
import {
  DIVISIONS, EVENT_TYPES, MAX_GUESTS, MAX_ORGANIZERS, fromDhakaInput, toDhakaInput,
} from '../lib/events.js'
import DietaryTagPicker from './DietaryTagPicker.jsx'
import ThemePicker from './ThemePicker.jsx'
import VoiceEventFill from './VoiceEventFill.jsx'
import { eventTheme, suggestedTheme } from '../lib/eventThemes.js'
import FormField from './FormField.jsx'
import SelectField from './SelectField.jsx'

const FIELDS = [
  'title', 'eventType', 'eventDate', 'division', 'venue', 'guestCount', 'budget', 'organizers',
  'dietaryTags', 'customDietaryTags', 'theme',
]
const DIVISION_OPTIONS = DIVISIONS.map((d) => ({ value: d, label: d }))

// The same rules the backend checks, so most mistakes show before saving.
// `initial` is set when editing: an unchanged date may already be in the past, so it isn't re-checked.
function validate(values, initial) {
  const errors = {}
  const title = values.title.trim()
  if (title.length < 3 || title.length > 120) errors.title = 'Title must be 3 to 120 characters.'
  if (!values.eventType) errors.eventType = 'Choose the type of event.'
  if (!values.eventDate) errors.eventDate = 'Choose the date and time.'
  else if ((!initial || values.eventDate !== initial.eventDate) && new Date(fromDhakaInput(values.eventDate)) <= new Date()) {
    errors.eventDate = 'The event must be in the future.'
  }
  if (!values.division) errors.division = 'Choose the division.'
  const venue = values.venue.trim()
  if (venue.length < 3 || venue.length > 200) errors.venue = 'Venue must be 3 to 200 characters.'
  if (!/^\d+$/.test(values.guestCount) || Number(values.guestCount) < 1 || Number(values.guestCount) > MAX_GUESTS) {
    errors.guestCount = `Guests must be a whole number from 1 to ${MAX_GUESTS}.`
  }
  if (!/^\d+(\.\d{1,2})?$/.test(values.budget.trim()) || Number(values.budget) > 1e9) {
    errors.budget = 'Budget must be an amount in taka, e.g. 250000 or 2500.50.'
  }
  const names = values.organizers.map((n) => n.trim())
  if (names.length === 0) errors.organizers = 'Add at least one organizer.'
  else if (names.some((n) => n.length < 2 || n.length > 80)) errors.organizers = 'Each organizer name must be 2 to 80 characters.'
  else if (new Set(names.map((n) => n.toLowerCase())).size !== names.length) errors.organizers = 'Each organizer can only be listed once.'
  return errors
}

// The request body: everything when creating; only what changed when editing.
function toBody(values, initial) {
  const body = {
    title: values.title.trim(),
    eventType: values.eventType,
    eventDate: fromDhakaInput(values.eventDate),
    division: values.division,
    venue: values.venue.trim(),
    guestCount: Number(values.guestCount),
    budget: Number(values.budget),
    organizers: values.organizers.map((n) => n.trim()),
    dietaryTags: values.dietaryTags,
    customDietaryTags: values.customDietaryTags,
    // '' (never picked): null, so the event keeps the theme that suits its type.
    theme: values.theme || null,
  }
  if (!initial) return body
  const initialBody = toBody(initial)
  return Object.fromEntries(Object.entries(body).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(initialBody[key])))
}

// The create and edit form. onSubmit(body) saves and may throw an ApiError; its message is shown
// next to the right field when possible. `initialValues` comes from eventFormValues() in lib/events.js;
// with `editing`, only the fields that changed are sent.
export default function EventForm({ initialValues, editing = false, submitLabel, savingLabel, onSubmit, onCancel }) {
  const [values, setValues] = useState(initialValues)
  const [errors, setErrors] = useState({})
  const [message, setMessage] = useState(null)
  const [saving, setSaving] = useState(false)
  // Earliest date the picker offers for a new event: now, worked out once when the form opens.
  const [earliestDate] = useState(() => toDhakaInput(new Date()))
  const diets = useDietaryTags()
  const initial = editing ? initialValues : null

  const set = (name, value) => {
    // Choosing another type of event brings back the theme that suits it ('' = automatic).
    setValues((current) => ({
      ...current,
      [name]: value,
      ...(name === 'eventType' && value !== current.eventType ? { theme: '' } : {}),
    }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }
  const update = (event) => set(event.target.name, event.target.value)
  // Several fields at once, from "Speak your event". A new type of event brings back its theme, as above.
  const fill = (patch) => {
    setValues((current) => ({
      ...current,
      ...patch,
      ...(patch.eventType && patch.eventType !== current.eventType ? { theme: '' } : {}),
    }))
    setErrors((current) => ({ ...current, ...Object.fromEntries(Object.keys(patch).map((key) => [key, undefined])) }))
    setMessage(null)
  }
  const dietLabels = Object.fromEntries((diets.tags || []).map((diet) => [diet.tag, diet.label]))
  const setOrganizer = (index, name) => set('organizers', values.organizers.map((n, i) => (i === index ? name : n)))

  async function submit(event) {
    event.preventDefault()
    const found = validate(values, initial)
    setErrors(found)
    setMessage(null)
    if (Object.keys(found).length) return

    const body = toBody(values, initial)
    if (editing && Object.keys(body).length === 0) {
      setMessage({ text: 'Nothing has changed yet.' })
      return
    }

    setSaving(true)
    try {
      await onSubmit(body)
    } catch (error) {
      const fieldError = fieldErrorFrom(error, FIELDS)
      if (fieldError) setErrors(fieldError)
      else setMessage({ text: error.message, reload: error.code === 'EVENT_CHANGED' })
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} noValidate>
      {/* Locked while saving: no double "Create", and errors always match what is on screen. */}
      <fieldset disabled={saving} className="space-y-5">
        {message && (
          <div role="alert" className="alert alert-error">
            {message.text}
            {message.reload && (
              <button type="button" onClick={() => window.location.reload()} className="ml-2 font-medium underline">
                Reload
              </button>
            )}
          </div>
        )}

        {/* New events only: describe the event out loud and AI fills in the fields below. */}
        {!editing && <VoiceEventFill values={values} dietLabels={dietLabels} onFill={fill} />}

        <FormField label="Event title" name="title" value={values.title} onChange={update} error={errors.title} />

        <div className="grid gap-5 sm:grid-cols-2">
          <SelectField
            label="Type of event" name="eventType" value={values.eventType} onChange={update} error={errors.eventType}
            options={EVENT_TYPES} placeholder="Choose…"
          />
          <FormField
            label="Date and time (Dhaka time)" name="eventDate" type="datetime-local"
            value={values.eventDate} onChange={update} error={errors.eventDate}
            min={editing ? undefined : earliestDate}
          />
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          <SelectField
            label="Division" name="division" value={values.division} onChange={update} error={errors.division}
            options={DIVISION_OPTIONS} placeholder="Choose…"
          />
          <div className="sm:col-span-2">
            <FormField label="Venue (address)" name="venue" value={values.venue} onChange={update} error={errors.venue} />
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Number of guests" name="guestCount" type="number" inputMode="numeric" min="1" max={MAX_GUESTS} step="1"
            value={values.guestCount} onChange={update} error={errors.guestCount}
          />
          <FormField
            label="Budget (৳)" name="budget" type="number" inputMode="decimal" min="0" step="0.01"
            value={values.budget} onChange={update} error={errors.budget}
          />
        </div>

        <fieldset aria-describedby={errors.organizers ? 'organizers-error' : 'organizers-hint'}>
          <legend className="text-sm font-medium text-gray-800">Organizers</legend>
          <p id="organizers-hint" className="text-xs text-gray-500">The people sharing the planning and costs. Up to {MAX_ORGANIZERS}.</p>
          <div className="mt-2 space-y-2">
            {values.organizers.map((name, index) => (
              <div key={index} className="flex gap-2">
                <input
                  aria-label={`Organizer ${index + 1}`}
                  value={name}
                  onChange={(event) => setOrganizer(index, event.target.value)}
                  aria-invalid={Boolean(errors.organizers)}
                  className="input"
                />
                {values.organizers.length > 1 && (
                  <button
                    type="button"
                    onClick={() => set('organizers', values.organizers.filter((_, i) => i !== index))}
                    aria-label={`Remove organizer ${index + 1}`}
                    className="btn btn-secondary"
                  >
                    Remove
                  </button>
                )}
              </div>
            ))}
          </div>
          {values.organizers.length < MAX_ORGANIZERS && (
            <button
              type="button"
              onClick={() => set('organizers', [...values.organizers, ''])}
              className="link text-sm mt-2"
            >
              + Add organizer
            </button>
          )}
          {errors.organizers && <p id="organizers-error" className="mt-1 text-sm text-red-600">{errors.organizers}</p>}
        </fieldset>

        <DietaryTagPicker
          legend="Dietary needs"
          hint="Diets the whole event should cater for. Guests can add their own needs when they reply."
          tags={diets.tags}
          loadError={diets.error}
          selected={values.dietaryTags}
          onSelectedChange={(keys) => set('dietaryTags', keys)}
          custom={values.customDietaryTags}
          onCustomChange={(list) => set('customDietaryTags', list)}
          error={errors.dietaryTags || errors.customDietaryTags}
        />

        <div>
          <ThemePicker
            legend="Theme"
            value={eventTheme(values).value}
            suggested={suggestedTheme(values)}
            onChange={(theme) => set('theme', theme)}
          />
          <p className="mt-2 text-xs text-gray-600">
            {errors.theme || (values.theme
              ? 'You picked this theme, so it stays when you change the type or title.'
              : 'Picked automatically from the type of event and the title, and it changes with them. Pick one to keep it.')}
            {!errors.theme && values.theme && (
              <>
                {' '}
                <button type="button" onClick={() => set('theme', '')} className="link">Match my event again</button>
              </>
            )}
          </p>
        </div>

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
            className="btn btn-primary"
          >
            {saving ? savingLabel : submitLabel}
          </button>
        </div>
      </fieldset>
    </form>
  )
}
