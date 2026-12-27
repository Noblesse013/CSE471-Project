// "Speak your event": what AI heard (POST /api/ai/event-from-voice) -> choices for the create form.
//
//   const choices = voiceChoices(data.fields, values, dietLabels)
//   // the host ticks the ones to use; empty fields are ticked already
//   const patch = voicePatch(choices, ticked)          // { title: '…', guestCount: '200', … }
//
// Each choice: { key, label, value (as the form holds it), shown (as the host reads it), current
// (what the field shows now, '' when empty), checked, timeGuessed }.
import { EVENT_TYPE_LABELS, formatDhaka, formatTaka, fromDhakaInput } from './events.js'

// A date said without a time gets 6:00 pm, and the host is told so.
export const DEFAULT_TIME = '18:00'

export const VOICE_LABELS = {
  title: 'Event title',
  eventType: 'Type of event',
  eventDate: 'Date and time',
  division: 'Division',
  venue: 'Venue',
  guestCount: 'Number of guests',
  budget: 'Budget',
  dietaryTags: 'Dietary needs',
}

const showDate = (value) => formatDhaka(fromDhakaInput(value), { dateStyle: 'medium', timeStyle: 'short' })
const showDiets = (tags, labels) => tags.map((tag) => labels[tag] || tag).join(', ')

export function voiceChoices(fields, values, dietLabels = {}) {
  const choices = []
  const add = (key, value, shown, current, extra = {}) => {
    choices.push({ key, label: VOICE_LABELS[key], value, shown, current, checked: !current, timeGuessed: false, ...extra })
  }
  if (!fields) return choices

  if (fields.title && fields.title !== values.title.trim()) add('title', fields.title, fields.title, values.title.trim())
  if (fields.eventType && fields.eventType !== values.eventType) {
    add('eventType', fields.eventType, EVENT_TYPE_LABELS[fields.eventType] || fields.eventType, EVENT_TYPE_LABELS[values.eventType] || '')
  }
  if (fields.eventDate) {
    const value = `${fields.eventDate}T${fields.eventTime || DEFAULT_TIME}`
    if (value !== values.eventDate) {
      add('eventDate', value, showDate(value), values.eventDate ? showDate(values.eventDate) : '', { timeGuessed: !fields.eventTime })
    }
  }
  if (fields.division && fields.division !== values.division) add('division', fields.division, fields.division, values.division)
  if (fields.venue && fields.venue !== values.venue.trim()) add('venue', fields.venue, fields.venue, values.venue.trim())
  if (Number.isInteger(fields.guestCount) && String(fields.guestCount) !== String(values.guestCount).trim()) {
    add('guestCount', String(fields.guestCount), String(fields.guestCount), String(values.guestCount).trim())
  }
  if (Number.isFinite(fields.budget) && String(fields.budget) !== String(values.budget).trim()) {
    const current = String(values.budget).trim()
    add('budget', String(fields.budget), formatTaka(fields.budget), current && Number.isFinite(Number(current)) ? formatTaka(Number(current)) : current)
  }
  // Diets are added to the ones already picked, never put in their place.
  const newDiets = (fields.dietaryTags || []).filter((tag) => !values.dietaryTags.includes(tag))
  if (newDiets.length) {
    add('dietaryTags', [...values.dietaryTags, ...newDiets], `+ ${showDiets(newDiets, dietLabels)}`, '', { checked: true })
  }
  return choices
}

// The ticked choices -> the form values to set.
export function voicePatch(choices, ticked) {
  return Object.fromEntries(choices.filter((choice) => ticked.has(choice.key)).map((choice) => [choice.key, choice.value]))
}
