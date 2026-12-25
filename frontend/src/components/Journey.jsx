import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { eventJourney, journeyTarget } from '../lib/journey.js'
import { prefersReducedMotion } from '../lib/motion.js'

// "Where is my event up to?" The six steps from created to held (lib/journey.js), with the next
// one to do and a button that goes there.
//
//   <JourneyTracker event={event} now={now} />   the full tracker on the event page (now: useNow())
//   <JourneyMeter event={event} />     a small meter and the next step, for a list row

export function JourneyTracker({ event, now }) {
  const journey = eventJourney(event)
  if (journey.cancelled) return null
  const { steps, next } = journey
  const waitingForTheDay = next && next.key === 'held' && new Date(event.eventDate).getTime() > now

  return (
    <section aria-labelledby="journey-heading" className="card rise mt-6 overflow-hidden" style={{ '--i': 1 }}>
      <div className="journey-head flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink bg-butter px-5 py-3">
        <div className="flex items-center gap-3">
          <ProgressRing done={journey.done} total={journey.total} />
          <h2 id="journey-heading" className="section-title">Event journey</h2>
        </div>
        <p className="chip bg-paper">
          <span className="font-display text-sm">{journey.done}</span> of {journey.total} steps done
        </p>
      </div>

      <ol className="grid grid-cols-3 gap-y-5 px-2 pt-5 pb-4 sm:grid-cols-6">
        {steps.map((step, index) => {
          const isNext = next && next.key === step.key
          return (
            <li key={step.key} className="relative flex flex-col items-center px-1 text-center">
              {index < steps.length - 1 && (
                <span
                  aria-hidden="true"
                  className={`absolute top-[17px] left-1/2 hidden h-[3px] w-full sm:block ${step.done ? 'bg-leaf' : 'bg-[repeating-linear-gradient(90deg,rgb(58_20_78/0.25)_0_6px,transparent_6px_11px)]'}`}
                />
              )}
              <span
                aria-hidden="true"
                className={`relative z-10 grid h-9 w-9 place-items-center rounded-full border-2 border-ink font-display text-sm transition-colors ${
                  step.done
                    ? 'bg-leaf text-white shadow-[2px_2px_0_var(--color-ink)]'
                    : isNext ? 'step-now bg-marigold text-ink shadow-[2px_2px_0_var(--color-ink)]' : 'bg-paper text-ink/50'
                }`}
              >
                {step.done ? '✓' : index + 1}
              </span>
              <span className={`mt-2 text-xs leading-tight ${step.done || isNext ? 'font-bold text-ink' : 'font-medium text-gray-500'}`}>
                {step.label}
              </span>
              <span className="sr-only">{step.done ? ' (done)' : isNext ? ' (next)' : ' (to do)'}</span>
            </li>
          )
        })}
      </ol>

      <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-t-2 border-dashed border-ink/20 px-5 py-4">
        {next ? (
          <>
            <span className="eyebrow bg-marigold text-ink">Next</span>
            <p className="min-w-0 flex-1 text-sm font-bold text-ink sm:text-base">
              {waitingForTheDay ? 'Enjoy the day! Afterwards, mark the event completed here.' : next.todo}
            </p>
            {!waitingForTheDay && <StepLink to={journeyTarget(next.key, event._id)} className="btn btn-primary btn-sm">Take me there →</StepLink>}
          </>
        ) : (
          <>
            <span className="eyebrow bg-leaf text-white">All done</span>
            <p className="min-w-0 flex-1 text-sm font-bold text-ink sm:text-base">Every step is done. Food left over? Share it with an orphanage nearby.</p>
            <Link to={`/food/new?eventId=${event._id}`} className="btn btn-accent btn-sm">Share leftovers</Link>
          </>
        )}
      </div>
    </section>
  )
}

// A ring that fills to the share of steps done: from empty when the page opens, and on again
// each time a step is done. Marigold while there is more to do, green when every step is done.
const RING = { size: 56, stroke: 6 }
export function ProgressRing({ done, total }) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? done : 0))
  useEffect(() => {
    // One frame at 0 first, so the browser has something to animate from.
    const frame = requestAnimationFrame(() => setShown(done))
    return () => cancelAnimationFrame(frame)
  }, [done])
  const radius = (RING.size - RING.stroke) / 2
  const length = 2 * Math.PI * radius
  const share = total > 0 ? Math.min(1, shown / total) : 0
  const complete = total > 0 && done >= total
  return (
    <span className="relative grid h-14 w-14 shrink-0 place-items-center" aria-hidden="true">
      <svg viewBox={`0 0 ${RING.size} ${RING.size}`} className="absolute inset-0 -rotate-90">
        <circle cx={RING.size / 2} cy={RING.size / 2} r={radius} fill="var(--color-paper)" stroke="rgb(58 20 78 / 0.15)" strokeWidth={RING.stroke} />
        <circle
          className="progress-ring-fill"
          cx={RING.size / 2} cy={RING.size / 2} r={radius} fill="none"
          stroke={complete ? 'var(--color-leaf)' : 'var(--color-marigold)'}
          strokeWidth={RING.stroke} strokeLinecap="round"
          strokeDasharray={length} strokeDashoffset={length * (1 - share)}
        />
      </svg>
      <span className="relative font-display text-sm leading-none text-ink">{complete ? '✓' : `${done}/${total}`}</span>
    </span>
  )
}

// A path opens a page; '#id' scrolls to that part of this page and moves the keyboard there.
function StepLink({ to, className, children }) {
  if (!to.startsWith('#')) return <Link to={to} className={className}>{children}</Link>
  function jump(event) {
    const target = document.getElementById(to.slice(1))
    if (!target) return
    event.preventDefault()
    target.scrollIntoView({ behavior: 'smooth', block: 'center' })
    target.setAttribute('tabindex', '-1')
    target.focus({ preventScroll: true })
    target.classList.remove('flash')
    void target.offsetWidth // restart the flash when pressed twice
    target.classList.add('flash')
  }
  return <a href={to} onClick={jump} className={className}>{children}</a>
}

export function JourneyMeter({ event }) {
  const journey = eventJourney(event)
  const label = journey.cancelled ? 'Cancelled' : `${journey.done} of ${journey.total} steps done`
  return (
    <div className="mt-3 max-w-sm">
      <div role="img" aria-label={label} className="step-meter">
        {journey.steps.map((step) => (
          <span key={step.key} data-done={step.done} data-next={Boolean(journey.next && journey.next.key === step.key)} />
        ))}
      </div>
      <p className="mt-1.5 text-xs text-gray-600">
        {journey.cancelled
          ? 'Cancelled'
          : journey.next
            ? <><span className="font-display text-[10px] tracking-wide text-brand-700 uppercase">Next</span> {journey.next.todo}</>
            : <span className="font-bold text-leaf-dark">✓ All steps done</span>}
      </p>
    </div>
  )
}
