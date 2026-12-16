import { initials } from '../lib/dashboards.js'
import { JOURNEY_STEPS, formatTime, journeyIndex, stepTimes } from '../lib/pickups.js'

// The "Pickup journey" from the Pickup Tracking mockup (Figma): Assigned → Collected → In transit →
// Delivered, with a tick and the time for each step reached. `expectedArrival` labels the last step.
// `showCollector` puts the collector's initials on the step they are at now, so the line reads
// like a story: where the food is, and who has it.
export default function PickupJourney({ pickup, expectedArrival, compact = false, showCollector = false }) {
  const times = stepTimes(pickup.activity)
  const reached = journeyIndex(pickup.status)
  const cancelled = pickup.status === 'cancelled'
  const collectorName = pickup.collector && typeof pickup.collector === 'object' ? pickup.collector.name : ''
  const who = showCollector && !cancelled && pickup.status !== 'delivered' ? initials(collectorName) : ''

  return (
    <ol aria-label="Pickup journey" className={`grid grid-cols-4 ${compact ? 'mt-3' : 'mt-5'}`}>
      {JOURNEY_STEPS.map((step, index) => {
        const done = !cancelled && index <= reached
        const lineDone = !cancelled && index < reached
        const time = times[step.status]
        const here = Boolean(who) && index === reached
        return (
          <li key={step.status} className="relative min-w-0" aria-current={index === reached ? 'step' : undefined}>
            <div className="flex items-center">
              <span
                title={here ? `${collectorName} is here` : undefined}
                className={`relative z-10 flex shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  here ? (compact ? 'h-8 w-8' : 'h-9 w-9') : compact ? 'h-6 w-6' : 'h-7 w-7'
                } ${here ? 'border-2 border-emerald-700 bg-white text-emerald-800' : done ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-600'}`}
              >
                {here ? who : done ? (
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-3.5 w-3.5">
                    <path d="m5 10.5 3.2 3L15 6.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : index + 1}
              </span>
              {index < JOURNEY_STEPS.length - 1 && (
                <span aria-hidden="true" className={`mx-2 h-0.5 flex-1 ${lineDone ? 'bg-emerald-700' : 'bg-gray-200'}`} />
              )}
            </div>
            <p className={`mt-2 pr-2 font-semibold leading-tight ${compact ? 'text-xs sm:text-sm' : 'text-sm'} ${done ? 'text-gray-900' : 'text-gray-500'}`}>
              {step.label}
              <span className="sr-only">{here ? ` (now, with ${collectorName})` : done ? ' (done)' : ' (not yet)'}</span>
            </p>
            <p className="text-xs text-gray-500">
              {done && time ? formatTime(time)
                : step.status === 'delivered' && !cancelled && expectedArrival ? `Expected ${formatTime(expectedArrival)}`
                : ''}
            </p>
          </li>
        )
      })}
    </ol>
  )
}
