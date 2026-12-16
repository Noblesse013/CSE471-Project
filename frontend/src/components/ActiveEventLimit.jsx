import { Link } from 'react-router-dom'
import { UPGRADE_PATH, activeEventsText } from '../lib/plans.js'

// "2 of 3 active events on your Plus plan", and what to do once the limit is reached (#70).
// `limit` comes from useActiveEventLimit() in lib/plans.js.
// The server still checks the limit when an event is created; this only explains it ahead of time.
export default function ActiveEventLimit({ limit, className = '' }) {
  if (!limit || limit.limit == null) return null
  if (limit.canCreate) {
    return <p className={`text-sm text-gray-600 ${className}`}>{activeEventsText(limit)}.</p>
  }
  return (
    <div role="status" className={`rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-950 ${className}`}>
      <p>
        <strong>{activeEventsText(limit)}.</strong> That&apos;s your plan&apos;s limit, so a new event can&apos;t be created yet.
      </p>
      <p className="mt-1">
        Complete or cancel an event you don&apos;t need, or{' '}
        <Link to={UPGRADE_PATH} className="font-medium text-amber-900 underline">upgrade your plan</Link> for more.
      </p>
    </div>
  )
}
