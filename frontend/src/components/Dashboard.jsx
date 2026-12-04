import PageHeading from './PageHeading.jsx'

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
    <main className="mx-auto max-w-6xl px-4 py-10">
      <PageHeading eyebrow={eyebrow} title={title} subtitle={subtitle}>{actions}</PageHeading>
      {children}
    </main>
  )
}

// A green "saved" line (e.g. after editing), shown under the heading.
export function Notice({ children }) {
  if (!children) return null
  return <p role="status" className="mt-6 rounded-md bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{children}</p>
}

// tiles: [{ key, label, value, hint, tone }]. A value of null shows "–" (still loading).
export function StatTiles({ tiles }) {
  return (
    <dl className="mt-8 grid grid-cols-2 gap-4 lg:grid-cols-4">
      {tiles.map((tile) => (
        <div key={tile.key} className="rounded-xl border border-gray-200 bg-white px-4 py-3 shadow-sm">
          <dt className="text-sm text-gray-600">{tile.label}</dt>
          <dd className={`text-2xl font-semibold ${tile.tone || 'text-gray-900'}`}>{tile.value ?? '–'}</dd>
          {tile.hint && <dd className="text-xs text-gray-500">{tile.hint}</dd>}
        </div>
      ))}
    </dl>
  )
}

// The white panel. `shown` is how many rows are listed (null while loading); `controls` sit on the right.
export function ListPanel({ title, shown, controls, children }) {
  return (
    <section className="mt-8 rounded-xl border border-gray-200 bg-white shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-5 py-4">
        <h2 className="text-lg font-semibold text-gray-900">
          {title} {shown != null && <span className="ml-1 text-sm font-normal text-gray-500">{shown} shown</span>}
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
        className="rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm"
      >
        {options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
      </select>
    </label>
  )
}

// A small grey line inside the panel: "Loading…", "No requests with this status."
export function PanelNote({ children }) {
  return <p className="px-5 py-6 text-sm text-gray-500">{children}</p>
}

// The big empty-state message inside the panel.
export function PanelEmpty({ title, children }) {
  return (
    <div className="px-5 py-10 text-center">
      <p className="font-medium text-gray-900">{title}</p>
      {children && <p className="mt-1 text-sm text-gray-600">{children}</p>}
    </div>
  )
}

// A red error line inside the panel, with an optional Try again button.
export function PanelError({ what, error, onRetry }) {
  return (
    <div role="alert" className="mx-5 my-4 rounded-md bg-red-50 px-4 py-3 text-sm text-red-700">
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
export const PRIMARY_BUTTON = 'rounded-md bg-emerald-700 px-5 py-2.5 text-sm font-medium text-white hover:bg-emerald-800'
export const SECONDARY_BUTTON = 'rounded-md border border-gray-300 bg-white px-4 py-2.5 text-sm text-gray-800 hover:bg-gray-50'
