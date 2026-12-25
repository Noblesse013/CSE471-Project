import { initials } from '../lib/dashboards.js'
import { JOURNEY_STEPS, formatTime, journeyIndex, stepTimes } from '../lib/pickups.js'
import { House, Van } from './FoodArt.jsx'

// The pickup journey: Assigned → Collected → On the way → Delivered, drawn as a road. The van
// drives to the step the pickup is at (with the food on its roof once collected) and parks at the
// home when it is delivered; the road rolls while it is moving. Under it, each step with a tick
// and its time. `expectedArrival` labels the last step. `showCollector` puts the collector's
// initials on the step they are at now, so the line reads like a story: where the food is, and
// who has it.
const LAST = JOURNEY_STEPS.length - 1

export default function PickupJourney({ pickup, expectedArrival, compact = false, showCollector = false }) {
  const times = stepTimes(pickup.activity)
  const reached = journeyIndex(pickup.status)
  const cancelled = pickup.status === 'cancelled'
  const delivered = pickup.status === 'delivered'
  const moving = !cancelled && reached >= 0 && !delivered
  const collectorName = pickup.collector && typeof pickup.collector === 'object' ? pickup.collector.name : ''
  const who = showCollector && !cancelled && !delivered ? initials(collectorName) : ''
  // How far along the road the van is (0..1); it stops just short of the house when delivered.
  const along = cancelled ? 0 : delivered ? 0.88 : Math.max(0, reached) / LAST
  const done = Math.max(0, cancelled ? 0 : reached) / LAST

  return (
    <div className={compact ? 'mt-3' : 'mt-5'}>
      <div aria-hidden="true" className={`relative ${compact ? 'h-14' : 'h-[4.5rem]'}`}>
        <div className="absolute right-[12.5%] bottom-2 left-[12.5%] h-[9px] overflow-hidden rounded-full border-2 border-ink/50 bg-sand">
          <div className={`pickup-road h-full w-[calc(100%+18px)] ${moving ? 'road-moving' : ''}`} />
        </div>
        <div
          className="absolute bottom-2 left-[12.5%] h-[9px] rounded-full border-2 border-ink bg-leaf transition-[width] duration-1000"
          style={{ width: `calc(75% * ${done})` }}
        />
        <House className={`absolute right-[12.5%] bottom-[11px] translate-x-1/2 ${compact ? 'w-10' : 'w-12'} ${delivered ? 'pop-hover' : ''}`} />
        {!cancelled && (
          <div
            className="absolute bottom-[12px] -translate-x-1/2 transition-[left] duration-1000 ease-out"
            style={{ left: `calc(12.5% + 75% * ${along})` }}
          >
            <Van loaded={reached >= 1} className={`${compact ? 'w-16' : 'w-20'} ${moving && reached >= 1 ? 'van-moving' : ''}`} />
          </div>
        )}
      </div>

      <ol aria-label="Pickup journey" className="grid grid-cols-4">
        {JOURNEY_STEPS.map((step, index) => {
          const stepDone = !cancelled && index <= reached
          const time = times[step.status]
          const here = Boolean(who) && index === reached
          return (
            <li key={step.status} className="flex min-w-0 flex-col items-center px-1 text-center" aria-current={index === reached ? 'step' : undefined}>
              <span
                title={here ? `${collectorName} is here` : undefined}
                className={`flex shrink-0 items-center justify-center rounded-full border-2 border-ink text-[11px] font-bold ${
                  here ? (compact ? 'h-7 w-7' : 'h-8 w-8') : compact ? 'h-5 w-5' : 'h-6 w-6'
                } ${here ? 'step-now bg-marigold text-ink' : stepDone ? 'bg-leaf text-white' : 'bg-paper text-ink/50'}`}
              >
                {here ? who : stepDone ? (
                  <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="3" className="h-3 w-3">
                    <path d="m5 10.5 3.2 3L15 6.5" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                ) : index + 1}
              </span>
              <p className={`mt-1.5 font-bold leading-tight ${compact ? 'text-xs sm:text-sm' : 'text-sm'} ${stepDone ? 'text-ink' : 'text-gray-500'}`}>
                {step.label}
                <span className="sr-only">{here ? ` (now, with ${collectorName})` : stepDone ? ' (done)' : ' (not yet)'}</span>
              </p>
              <p className="text-xs text-gray-500">
                {stepDone && time ? formatTime(time)
                  : step.status === 'delivered' && !cancelled && expectedArrival ? `Expected ${formatTime(expectedArrival)}`
                  : ''}
              </p>
            </li>
          )
        })}
      </ol>
    </div>
  )
}
