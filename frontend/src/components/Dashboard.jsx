import { useCallback, useState } from 'react'
import { AnimatedNumber, RowsLoading, Skeleton, Toast } from './Motion.jsx'
import PageHeading from './PageHeading.jsx'
import { Kite, Sparkle } from './Stickers.jsx'

// The parts every dashboard is built from, so they all have the coordinator's layout:
//
//   <DashboardPage eyebrow title subtitle actions>      the heading, with buttons on the right
//     <StatTiles tiles />                                 count tiles along the top
//     <ListPanel title shown controls>                    one white panel with a filter
//       <RowList columns headings> <Row columns> …        a header row, then one row per item
//
// `columns` is a full Tailwind class like 'md:grid-cols-[8rem_minmax(0,1fr)]', written out in the
// page itself (not built from pieces), so Tailwind can find it.

export function DashboardPage({ eyebrow, title, subtitle, actions, children }) {
  return (
    <main className="page">
      <PageHeading eyebrow={eyebrow} title={title} subtitle={subtitle}>{actions}</PageHeading>
      {children}
    </main>
  )
}

// A "saved" message (e.g. after editing), shown as a toast at the bottom of the screen so it is
// seen wherever the page is scrolled to. Give it a new `key` to show the same words again.
export function Notice({ children, tone = 'success' }) {
  const [closed, setClosed] = useState(null)
  const close = useCallback(() => setClosed(children), [children])
  if (!children || closed === children) return null
  return <Toast tone={tone} onClose={close}>{children}</Toast>
}

// tiles: [{ key, label, value, hint, tone }]. A value of null shows a grey shape (still loading).
export function StatTiles({ tiles }) {
  return (
    <dl className="slap-in tilt mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
      {tiles.map((tile, index) => <CountTile key={tile.key} {...tile} index={index} />)}
    </dl>
  )
}

// One count on a bright sticker; the colours take turns along a row (`index`). A red or amber
// `tone` with a number above zero means "needs a look": that tile turns white with a red outline
// and a Check tag instead, so a warning is never lost among the colours.
const TILE_COLOURS = ['tile-turquoise', 'tile-marigold', 'tile-leaf', 'tile-blush']

export function CountTile({ label, value, hint, tone = '', index = 0 }) {
  const alert = /red|amber/.test(tone) && value != null && value !== 0 && value !== '0'
  return (
    <div className={`card tilt-3d px-5 py-4 ${alert ? 'border-red-700' : TILE_COLOURS[index % TILE_COLOURS.length]}`}>
      <dt className="flex items-start justify-between gap-2 text-sm leading-snug font-bold text-ink">
        {label}
        {alert && <span className="shrink-0 rounded-full bg-red-700 px-2 py-0.5 font-display text-[10px] text-white">Check</span>}
      </dt>
      <dd className={`mt-1.5 font-display text-3xl leading-none ${alert ? tone : 'text-ink'}`}>
        {value == null ? <Skeleton className="my-0.5 h-7 w-16 opacity-60" /> : <AnimatedNumber value={value} />}
      </dd>
      {hint && <dd className="mt-1.5 text-xs leading-snug font-medium text-ink">{hint}</dd>}
    </div>
  )
}

// The white panel. `shown` is how many rows are listed (null while loading); `controls` sit on the right.
export function ListPanel({ title, shown, controls, children }) {
  return (
    <section className="card mt-8 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b-2 border-ink bg-butter px-5 py-4 sm:px-6">
        <h2 className="section-title">
          {title} {shown != null && <span className="ml-1 font-sans text-sm font-semibold text-gray-700">{shown} shown</span>}
        </h2>
        {controls && <div className="flex flex-wrap items-center gap-3">{controls}</div>}
      </div>
      {children}
    </section>
  )
}

// The "Show [All …]" drop-down in a panel's corner. options: [{ value, label }]
export function FilterSelect({ value, onChange, options, label = 'Show' }) {
  return (
    <label className="flex items-center gap-2 text-sm text-gray-700">
      {label}
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="input w-auto py-1.5 pr-8"
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  )
}

// A small grey line inside the panel: "Loading…", "No requests with this status."
export function PanelNote({ children }) {
  if (typeof children === 'string' && children.startsWith('Loading')) return <RowsLoading />
  return <p className="px-5 py-6 text-sm text-gray-500">{children}</p>
}

// The big empty-state message inside the panel.
export function PanelEmpty({ title, children }) {
  return (
    <div className="px-5 py-10 text-center">
      <div aria-hidden="true" className="relative mx-auto mb-3 h-24 w-24">
        <Kite className="float absolute inset-x-5 top-0 h-24" />
        <Sparkle className="twinkle absolute top-1 left-0 w-5" />
        <Sparkle className="twinkle-late absolute right-0 bottom-6 w-4" colour="#00a9a6" />
      </div>
      <p className="font-serif text-lg font-bold text-ink">{title}</p>
      {children && <p className="mt-1 text-sm text-gray-600">{children}</p>}
    </div>
  )
}

// A red error line inside the panel, with an optional Try again button.
export function PanelError({ what, error, onRetry }) {
  return (
    <div role="alert" className="alert alert-error mx-5 my-4">
      Couldn&apos;t load {what}: {error && (error.message || String(error))}
      {onRetry && <button type="button" onClick={onRetry} className="ml-2 font-medium underline">Try again</button>}
    </div>
  )
}

export function RowList({ columns, headings, children }) {
  return (
    <ul className="divide-y divide-gray-100">
      <li className={`hidden gap-4 px-5 py-2 text-xs font-medium text-gray-500 md:grid ${columns}`}>
        {headings.map((heading, index) => <span key={heading || index}>{heading}</span>)}
      </li>
      {children}
    </ul>
  )
}

export function Row({ columns, children }) {
  return <li className={`grid gap-2 px-5 py-4 text-sm md:items-center md:gap-4 ${columns}`}>{children}</li>
}

// Every dashboard's "Actions" cell: links side by side on phones, stacked on wide screens.
export function RowActions({ children }) {
  return <span className="flex gap-3 md:flex-col md:gap-1">{children}</span>
}

// The buttons in the heading.
export const PRIMARY_BUTTON = 'btn btn-primary'
export const SECONDARY_BUTTON = 'btn btn-secondary'
