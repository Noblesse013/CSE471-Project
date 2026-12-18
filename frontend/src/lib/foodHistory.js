// #99 Food history (Round 5): the query string and the words the page uses. The server decides
// who may see which records; this file only shapes what the screen sends and shows.
import { dayLabel, dhakaDay } from './foodOutcome.js'

const MAX_SEARCH = 120
const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/

export const HISTORY_KINDS = [
  { value: '', label: 'Everything' },
  { value: 'donated', label: 'Donated' },
  { value: 'accepted', label: 'Accepted' },
  { value: 'distributed', label: 'Distributed' },
  { value: 'wasted', label: 'Wasted' },
]

export const historyKindLabel = (kind) =>
  (HISTORY_KINDS.find((item) => item.value === kind) || HISTORY_KINDS[0]).label

// What each recorded state means in the history table.
export const HISTORY_STATUS_LABELS = {
  awaiting: 'Waiting for confirmation',
  in_progress: 'Partly recorded',
  complete: 'All recorded',
}

export const historyStatusLabel = (status) => HISTORY_STATUS_LABELS[status] || 'Recorded'

const textOf = (value) => (typeof value === 'string' ? value.trim() : '')

// A real calendar day in YYYY-MM-DD form, like the backend checks.
function isDay(value) {
  if (!DAY_PATTERN.test(value)) return false
  const [y, m, d] = value.split('-').map(Number)
  const date = new Date(Date.UTC(y, m - 1, d))
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d
}

// Why the search can't run yet ('' when it can), checked before asking the server.
export function historyProblem(form = {}) {
  const q = textOf(form.q)
  if (q.length > MAX_SEARCH) return `Keep the search to ${MAX_SEARCH} characters.`
  const from = textOf(form.from)
  const to = textOf(form.to)
  if (from && !isDay(from)) return 'The start date must be a real day, written YYYY-MM-DD.'
  if (to && !isDay(to)) return 'The end date must be a real day, written YYYY-MM-DD.'
  if (from && to && from > to) return "The start date can't be after the end date."
  const kind = textOf(form.kind)
  if (kind && !HISTORY_KINDS.some((item) => item.value === kind)) return 'Choose a kind of history.'
  return ''
}

// The query string for GET /api/food-history. Empty fields are left out; page 1 is the default.
export function historyQuery(form = {}, page = 1) {
  const params = new URLSearchParams()
  const q = textOf(form.q)
  if (q) params.set('q', q)
  const from = textOf(form.from)
  if (from) params.set('from', from)
  const to = textOf(form.to)
  if (to) params.set('to', to)
  const kind = textOf(form.kind)
  if (kind) params.set('kind', kind)
  if (page > 1) params.set('page', String(page))
  const query = params.toString()
  return query ? `?${query}` : ''
}

// One row for the table: the numbers stay raw, so the page can format them with formatQuantity.
export function historyRows(rows = []) {
  return rows.map((row) => ({
    id: row._id,
    pickup: row.pickup || null,
    date: dayLabel(dhakaDay(row.deliveredAt)),
    foodName: row.foodName,
    unit: row.unit,
    donor: row.donor ? row.donor.name : null,
    receiver: row.coordinator ? row.coordinator.name : 'Unknown receiver',
    delivered: row.delivered,
    accepted: (row.parts && row.parts.accepted) || 0,
    distributed: (row.parts && row.parts.distributed) || 0,
    wasted: (row.parts && row.parts.disposed) || 0,
    remaining: row.remaining || 0,
    status: row.status,
    category: row.category,
  }))
}

// Where one record's full outcome opens (the Food outcome card), or null without a pickup id.
// Donors, hosts and admins can't open the pickup page, so the card has its own page under History.
export function outcomePath(pickupId) {
  return pickupId ? `/history/${encodeURIComponent(pickupId)}` : null
}

// '12 deliveries · page 2 of 3', or null when there is nothing to count.
export function historySummary(data = {}) {
  if (!data || !data.total) return null
  const count = `${data.total} ${data.total === 1 ? 'delivery' : 'deliveries'}`
  return data.pages > 1 ? `${count} · page ${data.page} of ${data.pages}` : count
}
