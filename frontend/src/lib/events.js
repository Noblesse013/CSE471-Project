// Event lists and formatting. The values must match backend/models/Event.js.

export const EVENT_TYPES = [
  { value: 'wedding', label: 'Wedding' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'corporate', label: 'Corporate / office' },
  { value: 'religious', label: 'Religious' },
  { value: 'community', label: 'Community' },
  { value: 'other', label: 'Other' },
]
export const EVENT_TYPE_LABELS = Object.fromEntries(EVENT_TYPES.map((t) => [t.value, t.label]))

export const DIVISIONS = ['Dhaka', 'Chattogram', 'Rajshahi', 'Khulna', 'Barishal', 'Sylhet', 'Rangpur', 'Mymensingh']

export const STATUS_STYLES = {
  draft: { label: 'Draft', className: 'bg-gray-100 text-gray-700' },
  published: { label: 'Published', className: 'bg-emerald-100 text-emerald-800' },
  completed: { label: 'Completed', className: 'bg-blue-100 text-blue-800' },
  cancelled: { label: 'Cancelled', className: 'bg-red-100 text-red-700' },
}

// Completed and cancelled events can't be edited or deleted.
export const LOCKED_STATUSES = ['completed', 'cancelled']

export const MAX_GUESTS = 5000
export const MAX_ORGANIZERS = 10

// All event times are Dhaka time (UTC+6, Bangladesh has no daylight saving), whatever the
// computer's own time zone is.
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000

export function formatDhaka(date, options = { dateStyle: 'full', timeStyle: 'short' }) {
  return new Date(date).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', ...options })
}

// A date from the API -> the "2026-12-20T18:00" text a datetime-local input shows, in Dhaka time.
export function toDhakaInput(date) {
  return new Date(new Date(date).getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 16)
}

// What a datetime-local input holds ("2026-12-20T18:00") -> an exact moment in Dhaka time for the API.
export function fromDhakaInput(value) {
  return `${value}:00+06:00`
}

// 250000 -> "৳2,50,000" (lakh grouping, as used in Bangladesh)
export function formatTaka(amount) {
  return `৳${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

// What the event form holds (all text, as inputs give it) for an event from the API, or for a new one.
export function eventFormValues(event, { organizerName = '' } = {}) {
  if (!event) {
    return {
      title: '', eventType: '', eventDate: '', division: '', venue: '',
      guestCount: '', budget: '', organizers: [organizerName],
      dietaryTags: [], customDietaryTags: [],
    }
  }
  return {
    title: event.title,
    eventType: event.eventType,
    eventDate: toDhakaInput(event.eventDate),
    division: event.division,
    venue: event.venue,
    guestCount: String(event.guestCount),
    budget: String(event.budget),
    organizers: [...event.organizers],
    dietaryTags: [...(event.dietaryTags || [])],
    customDietaryTags: [...(event.customDietaryTags || [])],
  }
}
