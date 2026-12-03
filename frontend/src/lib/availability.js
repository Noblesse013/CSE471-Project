import { useEffect, useState } from 'react'
import { api } from './api.js'

// Vendor availability calendars (#18). Days are "YYYY-MM-DD" in Dhaka time (UTC+6), the same as
// the backend (utils/availability.js). They are handled as text, so the browser's own time zone
// never moves a day.

const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000
export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// Today in Dhaka, e.g. "2026-12-05" even at 01:30 Dhaka time when UTC is still the 4th.
export function todayInDhaka(now = new Date()) {
  return new Date(now.getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10)
}

// "2026-12" -> the first and last day: ["2026-12-01", "2026-12-31"]
export function monthRange(month) {
  const [y, m] = month.split('-').map(Number)
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate()
  return [`${month}-01`, `${month}-${String(last).padStart(2, '0')}`]
}

// "2026-12" + 1 -> "2027-01"
export function addMonths(month, n) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7)
}

// "2026-12" -> "December 2026"
export function monthLabel(month) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
}

// The month as weeks of 7 cells (Sunday first); null fills the days outside the month.
export function monthGrid(month) {
  const [first, last] = monthRange(month)
  const [y, m] = month.split('-').map(Number)
  const lead = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  const days = Number(last.slice(8))
  const cells = [...Array(lead).fill(null), ...Array.from({ length: days }, (_, i) => `${first.slice(0, 8)}${String(i + 1).padStart(2, '0')}`)]
  while (cells.length % 7) cells.push(null)
  return Array.from({ length: cells.length / 7 }, (_, w) => cells.slice(w * 7, w * 7 + 7))
}

// Loads one month of GET /api/providers/:id/availability. The owner gets blackout dates with
// their reasons; everyone else gets free/busy only. reload() fetches the month again.
export function useMonthAvailability(providerId, month) {
  const [state, setState] = useState({ key: null, month: null, data: null, error: null })
  const [version, setVersion] = useState(0)
  const monthKey = `${providerId}/${month}`
  const key = `${monthKey}/${version}`

  useEffect(() => {
    if (!providerId) return undefined
    let active = true
    const [from, to] = monthRange(month)
    api(`/api/providers/${providerId}/availability?from=${from}&to=${to}`).then(
      ({ data }) => active && setState({ key, month: monthKey, data, error: null }),
      (error) => active && setState({ key, month: monthKey, data: null, error }),
    )
    return () => { active = false }
  }, [providerId, month, key, monthKey])

  // While reloading the same month, the old data stays on screen (no "Loading…" flash).
  const sameMonth = state.month === monthKey
  return {
    data: sameMonth ? state.data : null,
    error: sameMonth ? state.error : null,
    loading: state.key !== key,
    reload: () => setVersion((v) => v + 1),
  }
}
