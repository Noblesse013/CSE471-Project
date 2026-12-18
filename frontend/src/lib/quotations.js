// Provider quotations (#101). These lists must match backend/models/Quotation.js. The server is
// the source of truth; these helpers only decide which buttons to show and check a form before it
// is sent.
import { formatTaka } from './events.js'

export const MAX_NOTE = 1000
export const MAX_GUESTS = 5000
export const MAX_PRICE = 10000000
export const MAX_INCLUSIONS = 20
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

// UI STYLE: badge colours and labels for each quotation status.
export const QUOTATION_STATUS_STYLES = {
  requested: { label: 'Waiting for quote', className: 'bg-amber-50 text-amber-800' },
  quoted: { label: 'Quoted', className: 'bg-blue-50 text-blue-800' },
  revision_requested: { label: 'Revision asked', className: 'bg-purple-50 text-purple-800' },
  approved: { label: 'Approved', className: 'bg-emerald-50 text-emerald-800' },
  rejected: { label: 'Rejected', className: 'bg-red-50 text-red-700' },
  expired: { label: 'Expired', className: 'bg-gray-100 text-gray-600' },
  withdrawn: { label: 'Withdrawn', className: 'bg-gray-100 text-gray-600' },
}

// The status filter on the list pages: everything, or one status.
export const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...Object.entries(QUOTATION_STATUS_STYLES).map(([value, style]) => ({ value, label: style.label })),
]

// The words shown for each history action.
export const HISTORY_LABELS = {
  requested: 'Quotation requested',
  quoted: 'Quote sent',
  revised: 'Revised quote sent',
  revision_requested: 'Revision requested',
  approved: 'Approved',
  rejected: 'Rejected',
  withdrawn: 'Withdrawn',
  expired: 'Expired',
}

// Which buttons the host gets for a quotation in this status.
export function hostActions(quotation) {
  switch (quotation.status) {
    case 'requested': return ['withdraw']
    case 'quoted': return ['approve', 'revise', 'reject', 'withdraw']
    case 'revision_requested': return ['withdraw']
    default: return []
  }
}

// Which buttons the vendor gets for a quotation in this status.
export function vendorActions(quotation) {
  return ['requested', 'revision_requested'].includes(quotation.status) ? ['quote', 'reject'] : []
}

// The latest price, or null before the first quote.
export const latestPrice = (quotation) => (quotation.latest ? quotation.latest.price : null)

// Cheapest first by the latest price; quotations without a price come last (same order as the server).
export function sortByPrice(quotations) {
  return [...quotations].sort((a, b) => {
    const pa = latestPrice(a) ?? Infinity
    const pb = latestPrice(b) ?? Infinity
    if (pa !== pb) return pa - pb
    return new Date(a.createdAt) - new Date(b.createdAt)
  })
}

// The id of the cheapest quotation that can still be approved, to highlight it in the comparison.
export function cheapestOpenId(quotations) {
  const open = sortByPrice(quotations.filter((q) => q.status === 'quoted'))
  return open.length ? open[0].id : null
}

// "BDT 80,000" style price label, or a dash before the first quote.
export function priceText(quotation) {
  const price = latestPrice(quotation)
  return price == null ? '—' : formatTaka(price)
}

// "Hall, Decor\nLights" -> ["Hall", "Decor", "Lights"] (commas or new lines, blanks and repeats dropped).
export function parseInclusions(text) {
  const seen = new Set()
  return String(text || '').split(/[,\n]/).map((item) => item.trim()).filter((item) => {
    const key = item.toLowerCase()
    if (!item || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

// Checks the host's request form. -> { errors, body } (body is null when there are errors).
export function checkRequestForm(values, { today }) {
  const errors = {}
  if (!values.eventId) errors.eventId = 'Choose one of your events.'
  if (!DATE_PATTERN.test(values.date || '')) errors.date = 'Choose a date.'
  else if (values.date < today) errors.date = "The date can't be in the past."
  if (!values.shift) errors.shift = 'Choose a shift.'
  const guests = Number(values.guestCount)
  if (!Number.isInteger(guests) || guests < 1 || guests > MAX_GUESTS) errors.guestCount = `Enter 1 to ${MAX_GUESTS} guests.`
  if ((values.notes || '').length > MAX_NOTE) errors.notes = `At most ${MAX_NOTE} characters.`
  if (Object.keys(errors).length) return { errors, body: null }
  const body = { eventId: values.eventId, providerId: values.providerId, date: values.date, shift: values.shift, guestCount: guests }
  if (values.packageId) body.packageId = values.packageId
  if (values.notes && values.notes.trim()) body.notes = values.notes.trim()
  return { errors, body }
}

// Checks the vendor's quote form. -> { errors, body } (body is null when there are errors).
export function checkQuoteForm(values, { today, eventDay }) {
  const errors = {}
  const raw = String(values.price ?? '').trim()
  const price = Number(raw)
  if (!/^\d+$/.test(raw) || price > MAX_PRICE) errors.price = `Enter whole taka from 0 to ${MAX_PRICE.toLocaleString('en-IN')}.`
  if (!DATE_PATTERN.test(values.validUntil || '')) errors.validUntil = 'Choose the last day this quote is valid.'
  else if (values.validUntil < today) errors.validUntil = "It can't be in the past."
  else if (eventDay && values.validUntil > eventDay) errors.validUntil = "It can't be after the event day."
  const inclusions = parseInclusions(values.inclusions)
  if (inclusions.length > MAX_INCLUSIONS) errors.inclusions = `At most ${MAX_INCLUSIONS} items.`
  else if (inclusions.some((item) => item.length > 100)) errors.inclusions = 'Each item can be at most 100 characters.'
  if ((values.note || '').length > MAX_NOTE) errors.note = `At most ${MAX_NOTE} characters.`
  if (Object.keys(errors).length) return { errors, body: null }
  const body = { price, inclusions, validUntil: values.validUntil }
  if (values.note && values.note.trim()) body.note = values.note.trim()
  return { errors, body }
}

// "Revision requested by Rafi (version 1)" style line for one history entry.
export function historyText(entry) {
  const label = HISTORY_LABELS[entry.action] || entry.action
  const who = entry.actorRole === 'system' ? 'automatically' : `by ${entry.actor && entry.actor.name ? entry.actor.name : `the ${entry.actorRole}`}`
  const version = entry.version ? ` (version ${entry.version})` : ''
  return `${label} ${who}${version}`
}
