// Bookings (#101). These lists must match backend/models/Booking.js. The server is the source of
// truth; these helpers only decide which buttons to show and word the history timeline.

import { formatTaka } from './events.js'

export const MAX_NOTE = 1000

// UI STYLE: badge colours and labels for each booking status.
export const BOOKING_STATUS_STYLES = {
  pending: { label: 'Waiting for vendor', className: 'bg-amber-50 text-amber-800' },
  confirmed: { label: 'Confirmed', className: 'bg-emerald-50 text-emerald-800' },
  cancelled: { label: 'Cancelled', className: 'bg-red-50 text-red-700' },
  completed: { label: 'Completed', className: 'bg-gray-100 text-gray-700' },
}

// The status filter on the list pages: everything, or one status.
export const BOOKING_FILTER_OPTIONS = [
  { value: '', label: 'All statuses' },
  ...Object.entries(BOOKING_STATUS_STYLES).map(([value, style]) => ({ value, label: style.label })),
]

// The words shown for each history action.
export const BOOKING_HISTORY_LABELS = {
  created: 'Booking requested',
  confirmed: 'Confirmed',
  declined: 'Declined',
  cancelled: 'Cancelled',
  completed: 'Marked completed',
  deposit_paid: 'Deposit paid',
}

// Which buttons a host or vendor gets for this booking on this day (the server checks again).
export function bookingActions(booking, role, today) {
  const actions = []
  if (role === 'vendor' && booking.status === 'pending') actions.push('confirm', 'decline')
  if (['pending', 'confirmed'].includes(booking.status)) actions.push('cancel')
  if (booking.status === 'confirmed' && booking.date < today) actions.push('complete')
  return actions
}

// "Cancelled by Rafi (host)" style line for one history entry.
export function bookingHistoryText(entry) {
  const label = BOOKING_HISTORY_LABELS[entry.action] || entry.action
  const name = entry.actor && entry.actor.name ? entry.actor.name : `the ${entry.actorRole}`
  return `${label} by ${name} (${entry.actorRole})`
}

// Checks the reason typed for a decline or cancellation. -> an error message, or null.
export function reasonError(reason) {
  const text = String(reason || '').trim()
  if (!text) return 'Please give a reason.'
  if (text.length > MAX_NOTE) return `At most ${MAX_NOTE} characters.`
  return null
}

// True when the host can still pay the deposit (an active booking without one).
export const canPayDeposit = (booking, role) => role === 'host' && ['pending', 'confirmed'].includes(booking.status) && !booking.deposit && booking.depositDue > 0

// "Paid ৳17,000 · ৳68,000 due later" once paid, or "৳17,000 to pay" before.
export function depositText(booking) {
  if (booking.deposit) return `Paid ${formatTaka(booking.deposit.amountBdt)} · ${formatTaka(booking.deposit.balanceDue)} due later`
  return `${formatTaka(booking.depositDue)} to pay`
}
