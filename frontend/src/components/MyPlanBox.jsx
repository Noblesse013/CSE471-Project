import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api } from '../lib/api.js'
import { planEndText, scheduledText, usageLines } from '../lib/myPlan.js'

// UI STYLE: every colour, font and spacing of the "My plan" box on the host dashboard.
const STYLES = {
  // UI STYLE: the white rounded box (same look as the dashboard tiles).
  box: 'mt-8 card p-5',
  // UI STYLE: header row with the plan name on the left and the link on the right.
  header: 'flex flex-wrap items-start justify-between gap-3',
  eyebrow: 'eyebrow',
  // UI STYLE: plan name font and size.
  planName: 'mt-2 font-display text-2xl text-ink',
  muted: 'text-sm text-gray-500',
  // UI STYLE: amber note for a scheduled (downgrade) plan.
  scheduled: 'mt-2 inline-block rounded-md bg-amber-100 px-2.5 py-1 text-xs font-medium text-amber-900',
  // UI STYLE: the green "See plans" button.
  link: 'btn btn-primary',
  // UI STYLE: the usage bars: two columns on wider screens, label row, grey track and green fill (red when full).
  bars: 'mt-5 grid gap-4 sm:grid-cols-2',
  barLabel: 'flex justify-between text-sm text-gray-700',
  barValue: 'font-semibold text-gray-900',
  track: 'mt-1.5 h-3.5 overflow-hidden rounded-full border-2 border-ink bg-sand',
  fill: 'bar-grow h-full rounded-full bg-[repeating-linear-gradient(-45deg,var(--color-brand-500)_0_8px,var(--color-brand-600)_8px_16px)]',
  fillFull: 'bar-grow h-full rounded-full bg-red-600',
}

// "My plan" on the host dashboard (#80): the current plan, when it ends, any plan waiting to
// start, and how much of the plan is used. Shows nothing if it can't be loaded.
export default function MyPlanBox() {
  const [me, setMe] = useState(null)

  // Loads the host's plan and usage once.
  useEffect(() => {
    let active = true
    api('/api/subscriptions/me').then(({ data }) => active && setMe(data), () => active && setMe(null))
    return () => { active = false }
  }, [])

  if (!me) return null
  const scheduled = scheduledText(me)
  return (
    <section aria-label="My plan" className={STYLES.box}>
      <div className={STYLES.header}>
        <div>
          <p className={STYLES.eyebrow}>My plan</p>
          <p className={STYLES.planName}>{me.plan.name}</p>
          <p className={STYLES.muted}>{planEndText(me)}</p>
          {scheduled && <p className={STYLES.scheduled}>{scheduled}</p>}
        </div>
        <Link to="/plans" className={STYLES.link}>See plans</Link>
      </div>
      <div className={STYLES.bars}>
        {usageLines(me.usage).map((line) => (
          <div key={line.key}>
            <p className={STYLES.barLabel}>
              <span>{line.label}</span>
              <span className={STYLES.barValue}>{line.text}</span>
            </p>
            <div className={STYLES.track} role="progressbar" aria-label={line.label} aria-valuenow={line.percent} aria-valuemin={0} aria-valuemax={100}>
              {/* UI STYLE: bar width follows the share used. */}
              <div className={line.full ? STYLES.fillFull : STYLES.fill} style={{ width: `${line.percent}%` }} />
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
