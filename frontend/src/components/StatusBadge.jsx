import { STATUS_STYLES } from '../lib/events.js'

export default function StatusBadge({ status }) {
  const style = STATUS_STYLES[status] || { label: status, className: 'bg-gray-100 text-gray-700' }
  return <span className={`inline-block rounded-full px-2.5 py-0.5 text-xs font-medium ${style.className}`}>{style.label}</span>
}
