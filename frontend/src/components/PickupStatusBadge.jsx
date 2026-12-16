import { COLLECTOR_AVAILABILITY, PICKUP_STATUS_STYLES } from '../lib/pickups.js'

// The dot-and-label badge from the pickup mockups (Figma): "• In transit".
// `status` is a pickup status, or "delayed" / "late". `styles` swaps the label set (collector availability).
export default function PickupStatusBadge({ status, styles = PICKUP_STATUS_STYLES }) {
  const style = styles[status] || { label: String(status).replaceAll('_', ' '), className: 'bg-gray-100 text-gray-700' }
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ${style.className}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current" />
      {style.label}
    </span>
  )
}

export function AvailabilityBadge({ availability }) {
  return <PickupStatusBadge status={availability} styles={COLLECTOR_AVAILABILITY} />
}
