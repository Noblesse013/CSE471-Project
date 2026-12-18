// My impact: the words and tiles for GET /api/impact/mine. Every number comes from the donor's own
// delivered food; nothing here is made up. Amounts stay per unit, so kg and plates are never added.

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']

// "2026-12" -> "December 2026". Anything else is shown as it came.
export function monthLabel(month) {
  const match = /^(\d{4})-(\d{2})$/.exec(month || '')
  if (!match || Number(match[2]) < 1 || Number(match[2]) > 12) return month || ''
  return `${MONTHS[Number(match[2]) - 1]} ${match[1]}`
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`

// The four tiles at the top. `amount(value, unit)` writes an amount with its unit.
// Food shared is the largest unit's total, with how many other units there are as a hint.
export function impactTiles(impact, amount = (value, unit) => `${value} ${unit}`) {
  if (!impact) {
    return [
      { key: 'shared', label: 'Food shared', value: null },
      { key: 'pickups', label: 'Pickups completed', value: null },
      { key: 'organizations', label: 'Organizations reached', value: null },
      { key: 'people', label: 'People served on the street', value: null },
    ]
  }
  const { summary, totals } = impact
  const [first, ...more] = totals
  return [
    {
      key: 'shared',
      label: 'Food shared',
      value: first ? amount(first.delivered, first.unit) : '0',
      hint: more.length ? `and ${more.map((total) => amount(total.delivered, total.unit)).join(', ')}` : undefined,
    },
    { key: 'pickups', label: 'Pickups completed', value: String(summary.deliveries) },
    { key: 'organizations', label: 'Organizations reached', value: String(summary.organizations) },
    {
      key: 'people',
      label: 'People served on the street',
      value: String(summary.peopleServed),
      hint: 'Counted by street outreach groups',
    },
  ]
}

// One month's line, e.g. "2 deliveries · 30 plates, 10 kg".
export function monthText(month, amount = (value, unit) => `${value} ${unit}`) {
  const amounts = month.totals.map((total) => amount(total.delivered, total.unit)).join(', ')
  return `${count(month.deliveries, 'delivery', 'deliveries')} · ${amounts}`
}

const SHORT_MONTHS = MONTHS.map((name) => name.slice(0, 3))
const HOUR_MS = 60 * 60 * 1000
// The month it is now in Dhaka, "YYYY-MM".
export const dhakaMonth = (date = new Date()) => new Date(date.getTime() + 6 * HOUR_MS).toISOString().slice(0, 7)

// "2026-12" moved by `by` months, e.g. ("2026-01", -1) -> "2025-12".
export function addMonths(month, by) {
  const [year, number] = month.split('-').map(Number)
  const index = year * 12 + (number - 1) + by
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`
}

const COLUMNS_SHOWN = 6
const COLUMNS_MOST = 12

// The month chart's columns, oldest first, ending with this month. At least the last 6 months,
// further back if older deliveries came (at most 12). Months without deliveries are kept, so a
// quiet month shows as a gap. `height` is the share of the busiest month, 0-100; `year` is set on
// the first column and on each January, so the axis says which year it is.
export function monthColumns(months, thisMonth = dhakaMonth()) {
  const known = new Map(months.filter((m) => m.month <= thisMonth).map((m) => [m.month, m]))
  const oldest = [...known.keys()].sort()[0]
  let first = addMonths(thisMonth, -(COLUMNS_SHOWN - 1))
  if (oldest && oldest < first) first = oldest > addMonths(thisMonth, -(COLUMNS_MOST - 1)) ? oldest : addMonths(thisMonth, -(COLUMNS_MOST - 1))

  const columns = []
  for (let month = first; month <= thisMonth; month = addMonths(month, 1)) {
    const data = known.get(month)
    columns.push({ month, deliveries: data ? data.deliveries : 0, totals: data ? data.totals : [] })
  }
  const most = Math.max(0, ...columns.map((c) => c.deliveries))
  return columns.map((column, index) => ({
    ...column,
    short: SHORT_MONTHS[Number(column.month.slice(5)) - 1],
    year: index === 0 || column.month.endsWith('-01') ? column.month.slice(0, 4) : '',
    height: most > 0 ? Math.round((column.deliveries / most) * 100) : 0,
  }))
}

// The column picked when the page opens: the latest month with deliveries, else this month.
export function latestBusyMonth(columns) {
  const busy = columns.filter((c) => c.deliveries > 0)
  return (busy[busy.length - 1] || columns[columns.length - 1] || {}).month
}
