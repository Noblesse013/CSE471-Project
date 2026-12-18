import { useEffect, useState } from 'react'
import { api } from './api.js'

// The current USD -> BDT rate from GET /api/exchange-rate (#77), fetched once and shared by every
// price on the page. -> { rate, updatedAt, source, error } (rate is null while loading).
//
//   const { rate } = useExchangeRate()
//
// rememberExchangeRate(data) updates every user of the hook (e.g. after the admin saves a new rate).

let cached = null // { rate, updatedAt, source }
let pending = null
const listeners = new Set()

export function rememberExchangeRate(data) {
  cached = { rate: data.rate, updatedAt: data.updatedAt, source: data.source }
  for (const listener of listeners) listener(cached)
}

function load() {
  if (!pending) {
    pending = api('/api/exchange-rate').then(
      ({ data }) => { rememberExchangeRate(data); return cached },
      (error) => { pending = null; throw error }, // a later mount tries again
    )
  }
  return pending
}

export function useExchangeRate() {
  const [state, setState] = useState(() => ({ ...(cached || { rate: null, updatedAt: null, source: null }), error: null }))

  useEffect(() => {
    let active = true
    const listener = (value) => active && setState({ ...value, error: null })
    listeners.add(listener)
    if (!cached) load().catch((error) => active && setState((s) => ({ ...s, error })))
    return () => { active = false; listeners.delete(listener) }
  }, [])

  return state
}
