import { useEffect, useState } from 'react'
import { api } from './api.js'

// Surplus food (#24, #25) and who may use it (#23). The values and rules must match
// backend/models/FoodListing.js and backend/middleware/foodAccess.js.

// Mirrors canPostFood() in backend/middleware/foodAccess.js.
export function canPostFood(user) {
  return Boolean(user) && (user.role === 'donor' || user.role === 'host')
}

// Mirrors canRequestFood(): a coordinator whose documents an admin approved.
export function canRequestFood(user) {
  return Boolean(user) && user.role === 'coordinator' && user.status === 'active'
}

// #25 A fresh id for one form. Sending it with the post lets the backend treat a double-click
// or a retry after a lost response as the same post.
export function newClientRequestId() {
  const webCrypto = globalThis.crypto
  if (webCrypto && typeof webCrypto.randomUUID === 'function') return webCrypto.randomUUID()
  if (webCrypto && typeof webCrypto.getRandomValues === 'function') {
    const bytes = webCrypto.getRandomValues(new Uint8Array(16))
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  }
  return `post-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

// Counted units (plate, box, …) only take whole numbers; kg, g, litre and ml can have decimals.
export function unitTakesDecimals(unit, units) {
  const found = units && units.find((item) => item.unit === unit)
  return Boolean(found && found.continuous)
}

// The shared unit list from GET /api/food-units, loaded once per page load.
let request = null
function loadFoodUnits() {
  if (!request) {
    request = api('/api/food-units').then(({ data }) => data)
    request.catch(() => { request = null }) // try again next time
  }
  return request
}

// { units: the list (null while loading), error }
export function useFoodUnits() {
  const [state, setState] = useState({ units: null, error: null })
  useEffect(() => {
    let active = true
    loadFoodUnits().then(
      (units) => active && setState({ units, error: null }),
      (error) => active && setState({ units: null, error }),
    )
    return () => { active = false }
  }, [])
  return state
}

export const MAX_FOOD_QUANTITY = 10000

// The quantity check shared by the food post and food request forms ('' when it is fine).
// `what` finishes the sentence, e.g. 'how much food there is'.
export function quantityError(values, units, what) {
  const quantity = Number(values.quantity)
  if (!values.quantity.trim() || !Number.isFinite(quantity) || quantity <= 0 || quantity > MAX_FOOD_QUANTITY) {
    return `Enter ${what}: more than 0, up to ${MAX_FOOD_QUANTITY}.`
  }
  if (units && !unitTakesDecimals(values.unit, units) && !Number.isInteger(quantity)) {
    return 'Use a whole number for this unit.'
  }
  return ''
}

// A form's values and errors, with the handlers every food form uses:
//   update(event)       an input changed (uses the input's name)
//   set(name, value)    set one value and clear its error
//   locate(lat, lon)    the map point was picked
export function useFormValues(initial) {
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState({})
  const set = (name, value) => {
    setValues((current) => ({ ...current, [name]: value }))
    setErrors((current) => ({ ...current, [name]: undefined }))
  }
  const update = (event) => set(event.target.name, event.target.value)
  const locate = (lat, lon) => {
    setValues((current) => ({ ...current, lat, lon }))
    setErrors((current) => ({ ...current, lat: undefined, lon: undefined }))
  }
  return { values, errors, setErrors, set, update, locate }
}

// #26 Food requests. Must match backend/models/FoodRequest.js.
export const MAX_REQUEST_DEADLINE_DAYS = 30

// Status badges for food requests ("expired" is worked out by the backend from the deadline).
export const REQUEST_STATUS_STYLES = {
  pending: { label: 'Waiting for food', className: 'bg-amber-100 text-amber-800' },
  matched: { label: 'Food reserved', className: 'bg-emerald-100 text-emerald-800' },
  fulfilled: { label: 'Fulfilled', className: 'bg-blue-100 text-blue-800' },
  cancelled: { label: 'Cancelled', className: 'bg-red-100 text-red-700' },
  expired: { label: 'Expired', className: 'bg-gray-100 text-gray-700' },
}

// The unit and amount wording lives in quantity.js (no browser-only imports, so it can be tested).
export { formatQuantity, unitLabel } from './quantity.js'

// Status badges for food posts (#24, #28). "expired" is worked out by the backend.
export const LISTING_STATUS_STYLES = {
  open: { label: 'Open', className: 'bg-emerald-100 text-emerald-800' },
  partially_reserved: { label: 'Partly reserved', className: 'bg-amber-100 text-amber-800' },
  reserved: { label: 'Fully reserved', className: 'bg-blue-100 text-blue-800' },
  cancelled: { label: 'Cancelled', className: 'bg-red-100 text-red-700' },
  expired: { label: 'Expired', className: 'bg-gray-100 text-gray-700' },
}

// Mirrors convertQuantity() in backend/utils/matching.js: 500 g -> 0.5 kg. null if they can't be compared.
const BASE_UNITS = { g: { to: 'kg', factor: 0.001 }, ml: { to: 'litre', factor: 0.001 } }
// The admin overview's food totals, { kg, other: { plate: 30, … } }, as "20 kg + 30 plate".
export function formatFoodAmounts({ kg, other }) {
  const counted = Object.entries(other).map(([unit, n]) => `${n} ${unit.replace('_', ' ')}`)
  if (kg === 0 && counted.length > 0) return counted.join(', ')
  return [`${kg} kg`, ...counted].join(' + ')
}

export function convertQuantity(quantity, fromUnit, toUnit) {
  if (fromUnit === toUnit) return quantity
  const base = (unit) => BASE_UNITS[unit] || { to: unit, factor: 1 }
  const from = base(fromUnit)
  const to = base(toUnit)
  if (from.to !== to.to) return null
  return Math.round(((quantity * from.factor) / to.factor) * 1e6) / 1e6
}

// How long until something happens, for "ends in 45 min" warnings: "45 min", "1 h 20 min", "2 days".
// `ms` must be more than 0 (callers show their own "over" message otherwise).
export function timeLeftLabel(ms) {
  const minutes = Math.max(1, Math.round(ms / 60000))
  if (minutes < 60) return `${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return minutes % 60 ? `${hours} h ${minutes % 60} min` : `${hours} h`
  const days = Math.round(hours / 24)
  return days === 1 ? '1 day' : `${days} days`
}

// When the dashboards start warning: pickups ending within 2 hours, requests needed within a day.
export const PICKUP_SOON_MS = 2 * 60 * 60 * 1000
export const DEADLINE_SOON_MS = 24 * 60 * 60 * 1000
