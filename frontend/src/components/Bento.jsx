import { Link } from 'react-router-dom'
import { AnimatedNumber, Skeleton } from './Motion.jsx'
import { Marigold, Sparkle } from './Stickers.jsx'

// The bento box at the top of the coordinator, donor and host dashboards: tiles of different
// sizes, each with one job. The most important thing gets the big green tile.
//
//   <BentoGrid label>
//     <BigTile title value detail action />   two columns wide, two rows tall
//     <Tile label value hint warn />           four of these fill the right side
//     <Strip dot>…</Strip>                     one line across the bottom
//   </BentoGrid>

export function BentoGrid({ label, children }) {
  return (
    <section aria-label={label} className="slap-in tilt mt-8 grid grid-cols-2 gap-4 md:grid-cols-4">
      {children}
    </section>
  )
}

// value: the big number or words; detail: a line under it; action: { to, label } for one link.
export function BigTile({ title, value, detail, action, children }) {
  return (
    <div className="festive-panel sheen col-span-2 flex min-h-44 flex-col justify-between gap-4 rounded-[18px] border-2 border-ink p-6 text-white shadow-raised md:row-span-2">
      <Marigold className="spin-slow pointer-events-none absolute -right-12 -bottom-12 w-40 opacity-95" />
      <Sparkle className="twinkle pointer-events-none absolute top-5 right-6 w-7" />
      <p className="eyebrow relative self-start bg-paper text-brand-700">{title}</p>
      <div className="relative">
        {value !== undefined && <p className="font-display text-6xl leading-none [text-shadow:3px_3px_0_var(--color-ink)]"><Value value={value} /></p>}
        {children}
        {detail && <p className="mt-2 text-sm text-brand-50">{detail}</p>}
        {action && (
          <Link to={action.to} className="btn btn-accent mt-5">
            {action.label}
          </Link>
        )}
      </div>
    </div>
  )
}

// warn: turns the tile amber, for something that needs attention (late, ending soon).
export function Tile({ label, value, hint, warn = false }) {
  return (
    <div className={`bento-tile card tilt-3d p-5 text-ink ${warn ? 'is-warn' : ''}`}>
      <p className="flex items-start justify-between gap-2 text-sm leading-snug font-bold">
        {label}
        {warn && <span className="shrink-0 rounded-full bg-ink px-2 py-0.5 font-display text-[10px] text-butter">Look</span>}
      </p>
      <p className="mt-1.5 font-display text-4xl leading-none"><Value value={value} /></p>
      {hint && <p className="mt-1.5 text-xs leading-snug font-medium">{hint}</p>}
    </div>
  )
}

// dot: green when there is something good to say, grey otherwise.
export function Strip({ dot = false, children }) {
  return (
    <div className="no-tilt card col-span-2 flex items-center gap-3 bg-butter px-5 py-4 md:col-span-4">
      <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot ? 'live-dot bg-brand-500' : 'bg-gray-300'}`} />
      <div className="min-w-0 flex-1 text-sm text-gray-800">{children}</div>
    </div>
  )
}

// '–' means still loading: a grey shape stands in. Numbers count up when they arrive.
function Value({ value }) {
  if (value === '–') return <Skeleton className="my-1 h-[0.8em] w-[1.6em] opacity-60" />
  return <AnimatedNumber value={value} />
}
