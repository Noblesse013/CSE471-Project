import { JOURNEY_STEPS, formatTime, journeyIndex, stepTimes } from '../lib/pickups.js'

// The "Pickup journey" from the Pickup Tracking mockup (Figma): Assigned → Collected → In transit →
// Delivered, with a tick and the time for each step reached. `expectedArrival` labels the last step.
export default function PickupJourney({ pickup, expectedArrival, compact = false }) {
  const times = stepTimes(pickup.activity)
  const reached = journeyIndex(pickup.status)
  const cancelled = pickup.status === 'cancelled'

  return (
    <ol aria-label="Pickup journey" className={`grid grid-cols-4 ${compact ? 'mt-3' : 'mt-5'}`}>
      {JOURNEY_STEPS.map((step, index) => {
        const done = !cancelled && index <= reached
        const lineDone = !cancelled && index < reached
        const time = times[step.status]
        return (
          <li key={step.status} className="relative min-w-0" aria-current={index === reached ? 'step' : undefined}>
            <div className="flex items-center">
              <span
                className={`relative z-10 flex shrink-0 items-center justify-center rounded-full text-xs font-semibold ${
                  compact ? 'h-6 w-6' : 'h-7 w-7'
                } ${done ? 'bg-emerald-700 text-white' : 'bg-gray-100 text-gray-600'}`}
              >
                {done ? (
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2.5" className="h-3.5 w-3.5">
                    <path d="m5 10.5 3.2 3L15 6.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : index + 1}
              </span>
              {index < JOURNEY_STEPS.length - 1 && (
                <span aria-hidden="true" className={`mx-2 h-0.5 flex-1 ${lineDone ? 'bg-emerald-700' : 'bg-gray-200'}`} />
              )}
            </div>
            <p className={`mt-2 text-sm font-semibold ${done ? 'text-gray-900' : 'text-gray-500'}`}>
              {step.label}
              <span className="sr-only">{done ? ' (done)' : ' (not yet)'}</span>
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
