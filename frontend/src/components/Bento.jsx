import { Link } from 'react-router-dom'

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
    <section aria-label={label} className="mt-8 grid grid-cols-2 gap-3 md:grid-cols-4">
      {children}
    </section>
  )
}

// value: the big number or words; detail: a line under it; action: { to, label } for one link.
export function BigTile({ title, value, detail, action, children }) {
  return (
    <div className="col-span-2 flex min-h-44 flex-col justify-between gap-4 rounded-2xl bg-emerald-700 p-5 text-white md:row-span-2">
      <p className="text-sm font-semibold text-emerald-50">{title}</p>
      <div>
        {value !== undefined && <p className="text-6xl font-bold leading-none">{value}</p>}
        {children}
        {detail && <p className="mt-2 text-sm text-emerald-50">{detail}</p>}
        {action && (
          <Link to={action.to} className="mt-4 inline-block rounded-md bg-white px-4 py-2 text-sm font-semibold text-emerald-800 hover:bg-emerald-50">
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
    <div className={`rounded-2xl p-4 ${warn ? 'bg-amber-100 text-amber-950' : 'border border-gray-200 bg-white text-gray-900'}`}>
      <p className={`text-sm font-semibold ${warn ? 'text-amber-900' : 'text-gray-700'}`}>{label}</p>
      <p className="mt-1 text-3xl font-bold">{value}</p>
      {hint && <p className={`text-xs ${warn ? 'text-amber-900' : 'text-gray-500'}`}>{hint}</p>}
    </div>
  )
}

// dot: green when there is something good to say, grey otherwise.
export function Strip({ dot = false, children }) {
  return (
    <div className="col-span-2 flex items-center gap-3 rounded-2xl border border-gray-200 bg-white px-5 py-4 md:col-span-4">
      <span aria-hidden="true" className={`h-2.5 w-2.5 shrink-0 rounded-full ${dot ? 'bg-emerald-600' : 'bg-gray-300'}`} />
      <div className="min-w-0 flex-1 text-sm text-gray-800">{children}</div>
    </div>
  )
}
