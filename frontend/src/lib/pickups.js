import { formatDhaka } from './events.js'

// Pickups (#83-#85), shown the way the coordinator mockups (Figma) show them.
// Statuses must match backend/models/Pickup.js.

export const ACTIVE_STATUSES = ['assigned', 'collected', 'in_transit']
export const FINISHED_STATUSES = ['delivered', 'cancelled']

// The dot-and-label badges from the mockups. Colour is never the only signal: the label says it.
export const PICKUP_STATUS_STYLES = {
  pending: { label: 'Awaiting Assignment', className: 'bg-amber-50 text-amber-800' },
  assigned: { label: 'Assigned', className: 'bg-emerald-50 text-emerald-800' },
  collected: { label: 'Collected', className: 'bg-emerald-50 text-emerald-800' },
  in_transit: { label: 'In Transit', className: 'bg-emerald-50 text-emerald-800' },
  delivered: { label: 'Delivered', className: 'bg-emerald-100 text-emerald-900' },
  cancelled: { label: 'Cancelled', className: 'bg-red-50 text-red-700' },
  // Not statuses, but shown with the same badge.
  delayed: { label: 'Delayed', className: 'bg-amber-50 text-amber-800' },
  late: { label: 'Late', className: 'bg-red-50 text-red-700' },
}

// #87 The problem types a collector can report. Must match backend/models/Pickup.js.
export const PROBLEM_LABELS = {
  donor_unavailable: 'Donor not available',
  less_food: 'Less food than expected',
  unsafe_food: 'Food looks unsafe',
  vehicle_issue: 'Vehicle issue or accident',
  wrong_address: 'Wrong address or destination closed',
  other: 'Other problem',
}

export const COLLECTOR_AVAILABILITY = {
  available: { label: 'Available', className: 'bg-emerald-50 text-emerald-800' },
  busy: { label: 'Busy', className: 'bg-amber-50 text-amber-800' },
  off_duty: { label: 'Off duty', className: 'bg-gray-100 text-gray-700' },
}

// The four steps of the "Pickup journey" in the Pickup Tracking mockup.
export const JOURNEY_STEPS = [
  { status: 'assigned', label: 'Assigned' },
  { status: 'collected', label: 'Collected' },
  { status: 'in_transit', label: 'In Transit' },
  { status: 'delivered', label: 'Delivered' },
]

// The next status a pickup can move to, for "Update progress" (pending -> assigned is an assignment).
export const NEXT_STATUS = {
  assigned: { status: 'collected', label: 'Collected', hint: 'Picked up from the donor' },
  collected: { status: 'in_transit', label: 'In Transit', hint: 'On the way to the destination' },
  in_transit: { status: 'delivered', label: 'Delivered', hint: 'Arrived at the destination' },
}

// A short reference for a pickup, e.g. "PU-3F9A2C", from the end of its id.
export function pickupRef(pickup) {
  return `PU-${String(pickup._id).slice(-6).toUpperCase()}`
}

export const isDelayed = (pickup) => Boolean(pickup.revisedArrivalTime) && ACTIVE_STATUSES.includes(pickup.status)

// Times as in the mockups: "1:45 PM", "28 Oct 2026 · 1:45 PM" (Dhaka time).
export const formatTime = (date) => (date
  ? new Date(date).toLocaleTimeString('en-US', { timeZone: 'Asia/Dhaka', hour: 'numeric', minute: '2-digit' })
  : '')
export const formatDateTime = (date) => (date ? `${formatDhaka(date, { dateStyle: 'medium' })} · ${formatTime(date)}` : '')

// "2:00 PM – 2:30 PM" (or with dates when the window spans days), or '' if there is no window.
export function formatWindow(pickup) {
  const { pickupWindowStart: start, pickupWindowEnd: end } = pickup
  if (!start || !end) return ''
  const sameDay = formatDhaka(start, { dateStyle: 'medium' }) === formatDhaka(end, { dateStyle: 'medium' })
  return sameDay
    ? `${formatDhaka(start, { dateStyle: 'medium' })} · ${formatTime(start)} – ${formatTime(end)}`
    : `${formatDateTime(start)} – ${formatDateTime(end)}`
}

// When each journey step was reached, from the activity log: { assigned: Date, collected: Date, … }.
// A reassignment keeps the first "assigned" time.
export function stepTimes(activity = []) {
  const times = {}
  for (const event of activity) {
    if (event.type === 'assigned' && !times.assigned) times.assigned = event.at
    if (event.type === 'status_changed' && event.toStatus && !times[event.toStatus]) times[event.toStatus] = event.at
  }
  return times
}

// How far along the journey a pickup is: the index of the last step reached (-1 before assignment).
export function journeyIndex(status) {
  return JOURNEY_STEPS.findIndex((step) => step.status === status)
}

const name = (person) => (person && typeof person === 'object' ? person.name : null)

// One readable line per activity entry, for "Activity history".
export function describeActivity(event) {
  const by = name(event.actor)
  switch (event.type) {
    case 'created':
      return { title: 'Pickup arranged', detail: by ? `by ${by}` : '' }
    case 'assigned':
      return { title: `Assigned to ${name(event.collector) || 'a collector'}`, detail: by ? `by ${by}` : '' }
    case 'reassigned':
      return {
        title: `Reassigned to ${name(event.collector) || 'another collector'}`,
        detail: [name(event.previousCollector) && `was ${name(event.previousCollector)}`, by && `by ${by}`].filter(Boolean).join(' · '),
      }
    case 'status_changed': {
      const label = (PICKUP_STATUS_STYLES[event.toStatus] || { label: event.toStatus }).label
      return { title: label, detail: [event.reason || event.note, by && `by ${by}`].filter(Boolean).join(' · ') }
    }
    case 'cancelled':
      return { title: 'Cancelled', detail: [event.reason, by && `by ${by}`].filter(Boolean).join(' · ') }
    case 'delay_reported':
      return {
        title: `Delay reported${event.revisedArrivalTime ? ` · revised ETA ${formatTime(event.revisedArrivalTime)}` : ''}`,
        detail: [event.reason, by && `by ${by}`].filter(Boolean).join(' · '),
      }
    case 'problem_reported':
      return {
        title: `Problem reported · ${PROBLEM_LABELS[event.problemType] || 'Other problem'}`,
        detail: [event.note, by && `by ${by}`].filter(Boolean).join(' · '),
      }
    default:
      return null
  }
}
