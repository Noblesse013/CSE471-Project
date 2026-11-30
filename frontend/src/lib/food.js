import { useEffect, useState } from 'react'
import { api } from './api.js'

// Surplus food (#24) and who may use it (#23). The values and rules must match
// backend/models/FoodListing.js and backend/middleware/foodAccess.js.

export const LISTING_STATUS_STYLES = {
  open: { label: 'Open', className: 'bg-emerald-100 text-emerald-800' },
  partially_reserved: { label: 'Partly reserved', className: 'bg-amber-100 text-amber-800' },
  reserved: { label: 'Reserved', className: 'bg-blue-100 text-blue-800' },
  expired: { label: 'Expired', className: 'bg-gray-100 text-gray-700' },
  cancelled: { label: 'Cancelled', className: 'bg-red-100 text-red-700' },
}

// Mirrors canPostFood() in backend/middleware/foodAccess.js.
export function canPostFood(user) {
  return Boolean(user) && (user.role === 'donor' || user.role === 'host')
}

// Mirrors canRequestFood(): a coordinator whose documents an admin approved.
export function canRequestFood(user) {
  return Boolean(user) && user.role === 'coordinator' && user.status === 'active'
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
