import { Link } from 'react-router-dom'
import { AnimatedNumber, Skeleton } from './Motion.jsx'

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
    <section aria-label={label} className="stagger mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
      {children}
    </section>
  )
}

// value: the big number or words; detail: a line under it; action: { to, label } for one link.
export function BigTile({ title, value, detail, action, children }) {
  return (
    <div className="festive-panel sheen col-span-2 flex min-h-44 flex-col justify-between gap-4 rounded-3xl p-6 text-white shadow-raised md:row-span-2">
      <p className="text-xs font-semibold tracking-[0.14em] text-brand-100 uppercase">{title}</p>
      <div>
        {value !== undefined && <p className="font-serif text-6xl font-bold leading-none"><Value value={value} /></p>}
        {children}
        {detail && <p className="mt-2 text-sm text-brand-50">{detail}</p>}
        {action && (
          <Link to={action.to} className="btn mt-5 bg-white text-brand-800 shadow-sm hover:bg-brand-50">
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
    <div className={`rounded-2xl p-5 ${warn ? 'border border-amber-200 bg-amber-50 text-amber-950' : 'card text-ink'}`}>
      <p className={`text-sm font-medium ${warn ? 'text-amber-900' : 'text-gray-600'}`}>{label}</p>
      <p className="mt-1 font-serif text-4xl font-bold"><Value value={value} /></p>
      {hint && <p className={`text-xs ${warn ? 'text-amber-900' : 'text-gray-500'}`}>{hint}</p>}
    </div>
  )
}

// dot: green when there is something good to say, grey otherwise.
export function Strip({ dot = false, children }) {
  return (
    <div className="card col-span-2 flex items-center gap-3 px-5 py-4 md:col-span-4">
      <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot ? 'live-dot bg-brand-600' : 'bg-gray-300'}`} />
      <div className="min-w-0 flex-1 text-sm text-gray-800">{children}</div>
    </div>
  )
}

// '–' means still loading: a grey shape stands in. Numbers count up when they arrive.
function Value({ value }) {
  if (value === '–') return <Skeleton className="my-1 h-[0.8em] w-[1.6em] opacity-60" />
  return <AnimatedNumber value={value} />
}
