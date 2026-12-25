import { useId } from 'react'
import { formatFoodAmounts } from '../lib/food.js'

// Charts for the admin dashboard, drawn with plain HTML and CSS from GET /api/admin/overview.
//
// Forms (one job each): food posts and events by status = one segmented bar each (parts of a
// whole); the last 14 days = four small column charts (change over time), one measure each, so
// they never share an axis; users by role = horizontal bars (compare sizes).
// Colours: one brand green for single-series charts; the segmented bars use the validated
// categorical order (blue, orange, aqua, yellow; checked with the dataviz palette validator).
// Three of those are under 3:1 on white, so every block that fits prints its number, the legend
// names every part, and every chart has a "Show the numbers" table.
// Every mark has a hover / keyboard-focus tooltip and an accessible name.

const SERIES = ['#257de0', '#f47230', '#00b894', '#f2a600']
const INK_ON = { '#f2a600': '#0b0b0b' } // dark text on yellow, white on the rest
const BRAND = '#047857'

const share = (n, total) => (total > 0 ? Math.round((n / total) * 100) : 0)
const DAY_LABEL = { day: 'numeric', month: 'short', timeZone: 'UTC' }
const dayLabel = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', DAY_LABEL)

function Tooltip({ children }) {
  return (
    <span
      role="tooltip"
      className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden -translate-x-1/2 whitespace-nowrap rounded-md bg-gray-900 px-2.5 py-1.5 text-xs font-normal text-white shadow-lg group-hover:block group-focus-visible:block"
    >
      {children}
    </span>
  )
}

// The numbers behind a chart, for screen readers, printing, and anyone who prefers a table.
function NumbersTable({ caption, columns, rows }) {
  return (
    <details className="mt-4 text-sm">
      <summary className="cursor-pointer select-none text-xs font-medium text-emerald-700 hover:underline">Show the numbers</summary>
      <table className="mt-2 w-full text-left text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-gray-500">
          <tr>{columns.map((c, i) => <th key={c} scope="col" className={`py-1 font-medium ${i ? 'text-right' : ''}`}>{c}</th>)}</tr>
        </thead>
        <tbody className="divide-y divide-gray-100 text-gray-800">
          {rows.map((row) => (
            <tr key={row[0]}>
              {row.map((cell, i) => (
                i === 0
                  ? <th key={i} scope="row" className="py-1 font-normal">{cell}</th>
                  : <td key={i} className="py-1 text-right tabular-nums">{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  )
}

function ChartCard({ title, subtitle, children, className = '' }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className={`rounded-xl border border-gray-200 bg-white p-5 shadow-sm ${className}`}>
      <h3 id={id} className="font-semibold text-gray-900">{title}</h3>
      {subtitle && <p className="text-xs text-gray-500">{subtitle}</p>}
      <div className="mt-4">{children}</div>
    </section>
  )
}

// One tall bar split into parts (max 28px), 2px white gaps, a number inside each block that fits,
// and a legend naming the parts in the same order.
function SegmentedBar({ label, parts }) {
  const total = parts.reduce((sum, p) => sum + p.n, 0)
  const coloured = parts.map((p, i) => ({ ...p, color: SERIES[i] }))
  const shown = coloured.filter((p) => p.n > 0)

  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-2">
        <p className="text-sm font-medium text-gray-800">{label}</p>
        <p className="text-xs text-gray-500 tabular-nums">{total} in total</p>
      </div>
      {total === 0 ? (
        <p className="rounded-md bg-gray-50 px-3 py-2 text-sm text-gray-500">Nothing yet.</p>
      ) : (
        <div role="img" aria-label={`${label}: ${shown.map((p) => `${p.label} ${p.n}`).join(', ')}`} className="flex h-7 gap-[2px]">
          {shown.map((p) => {
            const pct = (p.n / total) * 100
            return (
              <span
                key={p.label}
                tabIndex={0}
                aria-label={`${p.label}: ${p.n} (${share(p.n, total)}%)`}
                className="bar-grow group relative flex items-center justify-center rounded-[4px] text-xs font-semibold tabular-nums outline-none transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-gray-500 focus-visible:ring-offset-1"
                style={{ width: `${pct}%`, minWidth: '8px', backgroundColor: p.color, color: INK_ON[p.color] || '#ffffff' }}
              >
                {/* Only print the number where it fits comfortably. */}
                {pct >= 10 && p.n}
                <Tooltip>{p.label}: {p.n} · {share(p.n, total)}%</Tooltip>
              </span>
            )
          })}
        </div>
      )}
      <ul className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-600">
        {coloured.map((p) => (
          <li key={p.label} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-sm" style={{ backgroundColor: p.color }} />
            {p.label}{p.n === 0 && <span className="text-gray-400"> (0)</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

// What's happening right now: food posts and events, each split by status.
export function HappeningChart({ overview }) {
  const { food, events } = overview
  const s = food.posts.byShownStatus
  const foodParts = [
    { label: 'Open', n: s.open },
    { label: 'Partly reserved', n: s.partly_reserved },
    { label: 'Fully reserved', n: s.reserved },
    { label: 'Expired or cancelled', n: s.expired + s.cancelled },
  ]
  const eventParts = [
    { label: 'Published', n: events.byStatus.published },
    { label: 'Drafts', n: events.byStatus.draft },
    { label: 'Completed', n: events.byStatus.completed },
    { label: 'Cancelled', n: events.byStatus.cancelled },
  ]
  return (
    <ChartCard title="What's happening" subtitle="Surplus food and events right now, by status">
      <SegmentedBar label="Surplus food posts" parts={foodParts} />
      <div className="mt-6"><SegmentedBar label="Events" parts={eventParts} /></div>
      <p className="mt-5 rounded-md bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
        <strong>{food.reservations.active}</strong> active {food.reservations.active === 1 ? 'reservation' : 'reservations'} ·{' '}
        <strong>{formatFoodAmounts(food.held)}</strong> of food held for orphanages and outreach ·{' '}
        <strong>{food.requests.waiting}</strong> {food.requests.waiting === 1 ? 'request' : 'requests'} still open
      </p>
      <NumbersTable
        caption="Food posts and events by status"
        columns={['Status', 'Count']}
        rows={[...foodParts.map((p) => [`Food posts: ${p.label.toLowerCase()}`, p.n]), ...eventParts.map((p) => [`Events: ${p.label.toLowerCase()}`, p.n])]}
      />
    </ChartCard>
  )
}

// Fourteen thin columns from one baseline, with a hairline and label at the busiest day.
function DailyColumns({ title, days, noun }) {
  const total = days.reduce((sum, d) => sum + d.n, 0)
  const max = Math.max(...days.map((d) => d.n))
  const busiest = days.find((d) => d.n === max)
  const scale = Math.max(1, max)

  return (
    <div>
      <p className="text-sm text-gray-700"><span className="text-xl font-semibold text-gray-900 tabular-nums">{total}</span> {title}</p>
      <p className="text-xs text-gray-500">{max > 0 ? `Busiest: ${dayLabel(busiest.date)} (${max})` : 'None in the last 14 days'}</p>
      <div className="relative mt-3">
        {max > 0 && (
          <span className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-gray-200" aria-hidden="true">
            <span className="absolute -top-2 left-0 bg-white pr-1 text-[10px] text-gray-400 tabular-nums">{max}</span>
          </span>
        )}
        <div
          role="img"
          aria-label={`${title}, last ${days.length} days: ${days.map((d) => `${dayLabel(d.date)} ${d.n}`).join(', ')}`}
          className="flex h-24 items-end gap-[2px] border-b border-gray-300"
        >
          {days.map((d, i) => (
            <span
              key={d.date}
              tabIndex={0}
              aria-label={`${dayLabel(d.date)}: ${d.n} ${noun}`}
              className="group relative flex h-full flex-1 items-end justify-center rounded-sm outline-none hover:bg-gray-50 focus-visible:bg-gray-100"
            >
              <span
                className="block w-full max-w-[14px] rounded-t-[4px]"
                style={{
                  height: `${(d.n / scale) * 100}%`,
                  minHeight: d.n ? '4px' : 0,
                  backgroundColor: BRAND,
                  opacity: i === days.length - 1 ? 1 : 0.85,
                }}
              />
              <Tooltip>{dayLabel(d.date)}: {d.n} {noun}</Tooltip>
            </span>
          ))}
        </div>
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-gray-500">
        <span>{dayLabel(days[0].date)}</span>
        <span>{dayLabel(days[Math.floor(days.length / 2)].date)}</span>
        <span>Today</span>
      </div>
    </div>
  )
}

// The last 14 days: four small column charts, one measure each.
export function TimelineChart({ overview }) {
  const { timeline } = overview
  const measures = [
    ['new accounts', timeline.signups],
    ['food posts', timeline.foodPosts],
    ['reservations', timeline.reservations],
    ['events created', timeline.events],
  ]
  return (
    <ChartCard title={`The last ${timeline.days} days`} subtitle="What was added each day (Dhaka time). Hover or tab to a column for the day.">
      <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
        {measures.map(([title, days]) => <DailyColumns key={title} title={title} days={days} noun={title} />)}
      </div>
      <NumbersTable
        caption={`What was added each day, last ${timeline.days} days`}
        columns={['Day', 'Accounts', 'Food posts', 'Reservations', 'Events']}
        rows={timeline.signups.map((d, i) => [
          dayLabel(d.date), d.n, timeline.foodPosts[i].n, timeline.reservations[i].n, timeline.events[i].n,
        ]).reverse()}
      />
    </ChartCard>
  )
}

// Horizontal bars, one per role, longest = the biggest group. Value at the bar's end.
export function RolesChart({ overview }) {
  const { users } = overview
  const rows = [
    ['host', 'Event hosts'],
    ['donor', 'Food donors'],
    ['coordinator', 'Coordinators'],
    ['vendor', 'Vendors'],
    ['admin', 'Admins'],
  ].map(([role, label]) => ({ role, label, n: users.byRole[role] || 0 }))
  const max = Math.max(1, ...rows.map((r) => r.n))

  return (
    <ChartCard title="Who uses Utshob" subtitle={`${users.total} accounts by role`}>
      <ul className="space-y-3">
        {rows.map((row) => (
          <li key={row.role} className="grid grid-cols-[7rem_1fr] items-center gap-3 text-sm">
            <span className="text-gray-700">{row.label}</span>
            <span className="flex items-center gap-2">
              <span
                tabIndex={0}
                aria-label={`${row.label}: ${row.n} (${share(row.n, users.total)}% of users)`}
                className="bar-grow group relative block h-4 rounded-r-[4px] outline-none focus-visible:ring-2 focus-visible:ring-emerald-300"
                style={{ width: `${Math.max(row.n ? 2 : 0, (row.n / max) * 85)}%`, backgroundColor: BRAND }}
              >
                <Tooltip>{row.label}: {row.n} · {share(row.n, users.total)}% of users</Tooltip>
              </span>
              <span className="tabular-nums text-gray-900">{row.n}</span>
            </span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-xs text-gray-500">
        Coordinators: {users.coordinators.orphanage} orphanage, {users.coordinators.outreach} street outreach ·{' '}
        {users.byStatus.pending} waiting for approval
      </p>
      <NumbersTable
        caption="Accounts by role"
        columns={['Role', 'Accounts', 'Share']}
        rows={rows.map((r) => [r.label, r.n, `${share(r.n, users.total)}%`])}
      />
    </ChartCard>
  )
}
