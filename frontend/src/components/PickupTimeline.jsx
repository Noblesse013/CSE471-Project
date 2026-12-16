import { formatDhaka } from '../lib/events.js'

const TIME = { dateStyle: 'medium', timeStyle: 'short' }

function labelFor(event) {
  if (event.type === 'created') return 'Pickup arranged'
  if (event.type === 'assigned') return event.collector ? `Assigned to ${event.collector}` : 'Collector assigned'
  if (event.type === 'reassigned') return event.collector ? `Reassigned to ${event.collector}` : 'Collector reassigned'
  if (event.type === 'status_changed') {
    if (event.toStatus === 'cancelled') return 'Pickup cancelled'
    return `Status changed to ${(event.toStatus || 'unknown').replaceAll('_', ' ')}`
  }
  if (event.type === 'delay_reported') return 'Delay reported'
  return null
}

export default function PickupTimeline({ activity = [] }) {
  const events = activity.map((event) => ({ event, label: labelFor(event) })).filter(({ label }) => label)
  if (events.length === 0) return null

  return (
    <ol aria-label="Pickup progress" className="mt-2 space-y-1 border-l-2 border-emerald-100 pl-3">
      {events.map(({ event, label }, index) => (
        <li key={`${event.at || event.type}-${index}`} className="text-xs text-gray-600">
          <span className="font-medium text-gray-700">{label}</span>
          {event.actor?.name && <span> · {event.actor.name}</span>}
          {event.revisedArrivalTime && (
            <span> · revised ETA {formatDhaka(event.revisedArrivalTime, TIME)}</span>
          )}
          {event.reason && <span> · {event.reason}</span>}
          {event.at && (
            <time className="ml-1 text-gray-500" dateTime={event.at}>
              {formatDhaka(event.at, TIME)}
            </time>
          )}
        </li>
      ))}
    </ol>
  )
}
