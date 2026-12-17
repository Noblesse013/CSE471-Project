// The USD -> BDT exchange rate (#77). The admin sets it on the admin dashboard; GET /api/exchange-rate
// gives it to everyone. These limits must match backend/utils/exchangeRate.js. The server is still
// the source of truth: they only warn before an obviously invalid request is sent.
import { formatTaka } from './events.js'

export const MIN_RATE = 1
export const MAX_RATE = 1000
export const MAX_DECIMALS = 4

// What the admin typed -> { rate } or { error }. Accepts "122", "122.5", " 121.3333 ".
export function parseRateInput(text) {
  const value = String(text ?? '').trim()
  if (!value) return { error: 'Enter the rate: how many BDT one USD costs.' }
  if (!/^\d+(\.\d+)?$/.test(value)) return { error: 'The rate must be a number, e.g. 122.5.' }
  const rate = Number(value)
  if (!Number.isFinite(rate) || rate <= 0) return { error: 'The rate must be more than 0.' }
  if (rate < MIN_RATE || rate > MAX_RATE) return { error: `The rate must be between ${MIN_RATE} and ${MAX_RATE} BDT per USD.` }
  const decimals = value.includes('.') ? value.split('.')[1].length : 0
  if (decimals > MAX_DECIMALS) return { error: `The rate can have at most ${MAX_DECIMALS} decimals.` }
  return { rate }
}

// 5 USD at 121.3333 -> 606.67 (rounded to paisa, the same way the server does it).
export function usdToBdt(amountUsd, rate) {
  return Math.round(Number(amountUsd) * Number(rate) * 100) / 100
}

// 5 -> "$5", 4.5 -> "$4.50"
export function formatUsd(amount) {
  const n = Number(amount)
  return `$${n.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`
}

// { amountBdt, text: "৳610 ($5)" } for a USD price, or null while the rate is unknown.
export function priceLabel(amountUsd, rate) {
  if (rate == null || amountUsd == null || !Number.isFinite(Number(amountUsd))) return null
  const amountBdt = usdToBdt(amountUsd, rate)
  return { amountBdt, text: `${formatTaka(amountBdt)} (${formatUsd(amountUsd)})` }
}

// "1 USD = ৳121.3333" (all 4 decimals, unlike prices)
export function rateText(rate) {
  return `1 USD = ৳${Number(rate).toLocaleString('en-IN', { maximumFractionDigits: MAX_DECIMALS })}`
}
