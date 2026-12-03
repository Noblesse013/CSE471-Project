import { STATUS_STYLES } from '../lib/events.js'

// `styles` maps each status to { label, className }. Events are the default; food requests pass their own.
export default function StatusBadge({ status, styles = STATUS_STYLES }) {
  const style = styles[status] || { label: status, className: 'bg-gray-100 text-gray-700' }
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${style.className}`}>{style.label}</span>
}
