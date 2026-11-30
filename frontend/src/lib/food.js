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
