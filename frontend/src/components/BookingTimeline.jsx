import { formatDhaka } from '../lib/events.js'
import { bookingHistoryText } from '../lib/bookings.js'

// UI STYLE: every colour, font and spacing of the booking history timeline.
const STYLES = {
  // UI STYLE: the timeline line on the left and the gap between entries.
  timeline: 'space-y-3 border-l-2 border-gray-200 pl-4 text-sm',
  item: 'relative',
  // UI STYLE: the dot on the line; red for a cancellation or decline, green otherwise.
  dot: 'absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-emerald-600',
  stopDot: 'absolute -left-[1.4rem] top-1.5 h-2.5 w-2.5 rounded-full bg-red-500',
  // UI STYLE: entry text, the quoted reason and the grey time.
  text: 'text-gray-900',
  note: 'text-gray-600',
  time: 'text-xs text-gray-500',
}

// Every step of a booking, oldest first: what happened, who did it, why and when.
export default function BookingTimeline({ history }) {
  return (
    <ol className={STYLES.timeline}>
      {history.map((entry, index) => (
        <li key={`${entry.at}-${index}`} className={STYLES.item}>
          <span className={entry.to === 'cancelled' ? STYLES.stopDot : STYLES.dot} aria-hidden="true" />
          <p className={STYLES.text}>{bookingHistoryText(entry)}</p>
          {entry.note && <p className={STYLES.note}>“{entry.note}”</p>}
          <p className={STYLES.time}>{formatDhaka(entry.at, { dateStyle: 'medium', timeStyle: 'short' })}</p>
        </li>
      ))}
    </ol>
  )
}
