// Provider search for an event (#98). Calls only our backend: GET /api/search/event-providers
// (logged-in hosts only).
// The backend geocodes the location (Nominatim, max 1 request a second) and does all matching,
// so the browser never talks to Nominatim. Values here must match
// backend/controllers/providerSearchController.js and backend/utils/providerPreferences.js.
import { todayInDhaka } from './availability.js'

export const SEARCH_ENDPOINT = '/api/search/event-providers'

// The backend searches this far from the location when no radius is sent.
export const DEFAULT_RADIUS_KM = 25

// Ranking preferences (soft): a provider that mentions them ranks higher, none is left out.
// The backend also accepts `airConditioning`, an alias of `ac`, so only `ac` is offered here.
export const SEARCH_PREFERENCES = [
  { key: 'halal', label: 'Halal' },
  { key: 'vegetarian', label: 'Vegetarian' },
  { key: 'vegan', label: 'Vegan' },
  { key: 'outdoor', label: 'Outdoor space' },
  { key: 'parking', label: 'Parking' },
  { key: 'ac', label: 'Air-conditioned (AC)' },
  { key: 'wifi', label: 'Wi-Fi' },
]

// `outsideCatering` is a hard rule on the backend, so the form shows it on its own.
export const PREFERENCE_LABELS = {
  ...Object.fromEntries(SEARCH_PREFERENCES.map((p) => [p.key, p.label])),
  outsideCatering: 'Outside catering allowed',
}

// Why a category came back empty (noMatchReasons), and what the host can change.
export const NO_MATCH_REASONS = {
  OUT_OF_RANGE: { label: 'Some providers are farther away than your search radius.', tip: 'Widen the search radius.' },
  NO_MATCHING_PROVIDERS: { label: 'No approved providers are listed in this category yet.', tip: 'Try another category, or search all categories.' },
  OVER_BUDGET: { label: 'Every package that fits is over your budget.', tip: 'Raise the budget or lower the guest count.' },
  CAPACITY_TOO_SMALL: { label: "Some providers can't serve this many guests.", tip: 'Change the guest count.' },
  UNAVAILABLE_ON_DATE: { label: 'Some providers are booked or closed on that date.', tip: 'Try a different date.' },
  OUTSIDE_CATERING_NOT_ALLOWED: {
    label: "Some venues and restaurants don't allow an outside caterer.",
    tip: 'Untick "I am bringing my own caterer" to include them.',
  },
}

export const EMPTY_SEARCH = { location: '', category: '', budget: '', date: '', guestCount: '', outsideCatering: false, preferences: [], radiusKm: '' }

export const SEARCH_FIELDS = ['location', 'category', 'budget', 'date', 'guestCount', 'radiusKm', 'preferences']

const isRealDate = (value) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const d = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value
}

// The same rules as the backend, plus the fields this page needs (all but category and
// preferences are required here). Returns { field: message }; empty when the form is fine.
export function validateSearch(values, today = todayInDhaka()) {
  const errors = {}
  const location = values.location.trim()
  if (!location) errors.location = 'Enter where the event is, e.g. Gulshan, Dhaka.'
  else if (location.length < 2) errors.location = 'Type at least 2 letters.'
  else if (location.length > 200) errors.location = 'Keep it under 200 characters.'

  const budget = values.budget.trim()
  if (!budget) errors.budget = 'Enter your budget in taka.'
  else if (!Number.isFinite(Number(budget)) || Number(budget) <= 0) errors.budget = 'Budget must be a number greater than 0.'

  const guests = values.guestCount.trim()
  if (!guests) errors.guestCount = 'Enter how many guests are coming.'
  else if (!/^\d+$/.test(guests) || Number(guests) <= 0) errors.guestCount = 'Guest count must be a whole number greater than 0.'

  if (!values.date) errors.date = 'Pick the event date.'
  else if (!isRealDate(values.date)) errors.date = 'Enter a real date.'
  else if (values.date < today) errors.date = 'The date cannot be in the past.'

  const radius = values.radiusKm.trim()
  if (radius && (!Number.isFinite(Number(radius)) || Number(radius) <= 0)) errors.radiusKm = 'Radius must be a number greater than 0, or leave it empty.'

  return errors
}

// The query string for the backend. Only ticked preferences are sent (as true).
export function buildSearchQuery(values) {
  const params = new URLSearchParams({
    location: values.location.trim(),
    budget: values.budget.trim(),
    date: values.date,
    guestCount: values.guestCount.trim(),
  })
  if (values.category) params.set('category', values.category)
  // Only when the host typed one; otherwise the backend uses DEFAULT_RADIUS_KM.
  if (values.radiusKm.trim()) params.set('radiusKm', values.radiusKm.trim())
  const preferences = Object.fromEntries(values.preferences.map((key) => [key, true]))
  if (values.outsideCatering) preferences.outsideCatering = true
  if (Object.keys(preferences).length) params.set('preferences', JSON.stringify(preferences))
  return params.toString()
}

export const LOCATION_NOT_FOUND_MESSAGE = "We couldn't find that place in Bangladesh. Check the spelling or try a more specific place, such as \"Gulshan, Dhaka\"."

// A plain message for a failed search (never raw JSON). 400 messages come from the backend
// and are already written for people; 401 and 403 are shown by <LoadError>.
export function searchErrorMessage(error) {
  if (error.status === 0) return "Can't reach the server. Check your internet connection and try again."
  if (error.code === 'LOCATION_NOT_FOUND') return LOCATION_NOT_FOUND_MESSAGE
  if (error.status === 429) return 'Too many searches in a short time. Wait a few seconds and try again.'
  if (error.code === 'GEOCODER_UNAVAILABLE' || error.code === 'GEOCODER_ERROR') {
    return "We couldn't look up that location right now. Wait a moment and try again."
  }
  if (error.status >= 500) return 'Something went wrong on our side. Please try again.'
  return error.message || 'The search failed. Please try again.'
}

// 0.4 -> "0.4 km away", null -> null
export function distanceLabel(km) {
  return typeof km === 'number' && Number.isFinite(km) ? `${km < 10 ? km.toFixed(1) : Math.round(km)} km away` : null
}

// "2026-12-20" -> "20 Dec 2026"
export function dateLabel(value) {
  if (!isRealDate(value)) return value
  return new Date(`${value}T00:00:00+06:00`).toLocaleDateString('en-GB', { timeZone: 'Asia/Dhaka', day: 'numeric', month: 'short', year: 'numeric' })
}
