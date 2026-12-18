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

// How wide one month's bar is, as a share of the busiest month (by number of deliveries), 0-100.
export function monthBar(month, months) {
  const most = Math.max(0, ...months.map((m) => m.deliveries))
  return most > 0 ? Math.round((month.deliveries / most) * 100) : 0
}
