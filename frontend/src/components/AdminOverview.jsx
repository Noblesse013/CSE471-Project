import { useState } from 'react'
import { formatDhaka } from '../lib/events.js'
import { ROLE_LABELS } from '../lib/roles.js'
import { FilterSelect, ListPanel, PanelEmpty, Row, RowList } from './Dashboard.jsx'

// The admin's view of the whole platform (GET /api/admin/overview): who uses it, what each kind of
// user is doing, and the latest activity. `overview` is the API's data, or null while loading.

// One colour per area, so the four cards are told apart at a glance. Checked with the dataviz
// palette validator (all pairs, colour-blind safe). Colour is only an accent (stripe and icon);
// the title always names the card, and all text stays in the normal dark ink.
const AREA = {
  people: { color: '#6a4ce2', icon: '👥' },
  events: { color: '#ee7fac', icon: '🎉' },
  vendors: { color: '#f2a600', icon: '🏪' },
  food: { color: '#008a17', icon: '🍲' },
}

// One compact card: the title and its big number on one line, then the details in two short columns.
function OverviewCard({ area, title, total, totalLabel, lines }) {
  const { color, icon } = AREA[area]
  return (
    <section className="rounded-xl border border-l-4 border-gray-200 bg-white px-4 py-3 shadow-sm" style={{ borderLeftColor: color }}>
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wide text-gray-600">
          <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-md text-sm" style={{ backgroundColor: `${color}26` }}>{icon}</span>
          {title}
        </h3>
        <p className="text-xs text-gray-500"><span className="text-xl font-semibold text-gray-900 tabular-nums">{total}</span> {totalLabel}</p>
      </div>
      <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-1 border-t border-gray-100 pt-2 text-xs">
        {lines.map(([label, value, tone]) => (
          <div key={label} className="flex items-baseline justify-between gap-2">
            <dt className="truncate text-gray-600" title={label}>{label}</dt>
            <dd className={`font-medium tabular-nums ${tone || 'text-gray-900'}`}>{value}</dd>
          </div>
        ))}
      </dl>
    </section>
  )
}

const ACTIVITY_ICONS = { signup: '👤', food_post: '🍲', reservation: '🤝', event: '🎉' }
const ACTIVITY_COLUMNS = 'md:grid-cols-[2rem_minmax(0,1fr)_9rem_11rem]'

export function OverviewCards({ overview }) {
  if (!overview) return <p className="text-sm text-gray-500">Loading the overview…</p>
  const { users, events, vendors, food } = overview
  const reservedOther = Object.entries(food.reserved.other).map(([unit, n]) => `${n} ${unit.replace('_', ' ')}`).join(', ')

  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <OverviewCard
        area="people"
        title="People"
        total={users.total}
        totalLabel="accounts"
        lines={[
          ['Hosts', users.byRole.host],
          ['Donors', users.byRole.donor],
          ['Orphanages', users.coordinators.orphanage],
          ['Outreach', users.coordinators.outreach],
          ['Vendors', users.byRole.vendor],
          ['New this week', users.newThisWeek],
          ['Pending', users.byStatus.pending, users.byStatus.pending ? 'text-amber-700' : undefined],
          ['Rejected', users.byStatus.rejected, users.byStatus.rejected ? 'text-red-700' : undefined],
        ]}
      />
      <OverviewCard
        area="events"
        title="Events"
        total={events.total}
        totalLabel="events"
        lines={[
          ['Upcoming', events.upcoming],
          ['Completed', events.byStatus.completed],
          ['RSVP replies', events.rsvps.yes + events.rsvps.no + events.rsvps.maybe],
          ['Guests coming', events.rsvps.peopleComing],
        ]}
      />
      <OverviewCard
        area="vendors"
        title="Vendors"
        total={vendors.total}
        totalLabel="profiles"
        lines={[
          ['Approved', vendors.byCredential.approved, 'text-emerald-700'],
          ['Pending', vendors.byCredential.pending, vendors.byCredential.pending ? 'text-amber-700' : undefined],
          ['Rejected', vendors.byCredential.rejected],
          ['No documents', vendors.byCredential.not_submitted],
          ['Packages', vendors.packages.active],
          ['Inactive pkgs', vendors.packages.inactive],
        ]}
      />
      <OverviewCard
        area="food"
        title="Surplus food"
        total={food.posts.total}
        totalLabel="posts"
        lines={[
          ['Open now', food.posts.openNow, 'text-emerald-700'],
          ['Requests', food.requests.total],
          ['Reservations', food.reservations.active],
          ['Picked up', food.reservations.completed],
          ['Food held', `${food.reserved.kg} kg${reservedOther ? ` + ${reservedOther}` : ''}`],
          ['Cancelled', food.reservations.cancelled],
        ]}
      />
    </div>
  )
}

const KIND_FILTERS = [
  { value: 'all', label: 'Everything' },
  { value: 'signup', label: '👤 Sign-ups' },
  { value: 'food_post', label: '🍲 Food posts' },
  { value: 'reservation', label: '🤝 Reservations' },
  { value: 'event', label: '🎉 Events' },
]
const ROLE_FILTERS = [
  { value: 'all', label: 'Everyone' },
  ...['host', 'donor', 'coordinator', 'vendor', 'admin'].map((role) => ({ value: role, label: ROLE_LABELS[role] })),
]
const WHEN_FILTERS = [
  { value: 'all', label: 'Any time' },
  { value: '1', label: 'Last 24 hours' },
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
]
const PAGE = 15
const DAY_MS = 24 * 60 * 60 * 1000

// The activity log, filterable by what happened, who did it, when, and a text search.
export function RecentActivity({ overview }) {
  const [kind, setKind] = useState('all')
  const [role, setRole] = useState('all')
  const [when, setWhen] = useState('all')
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE)
  // "Last 24 hours" etc. count back from when the dashboard opened, so the list stays steady.
  const [now] = useState(() => Date.now())
  // Any filter change starts the list from the top again.
  const change = (set) => (value) => { set(value); setLimit(PAGE) }

  if (!overview) return null
  const { activity } = overview
  const words = query.trim().toLowerCase()
  const filtered = activity.filter((item) =>
    (kind === 'all' || item.kind === kind)
    && (role === 'all' || item.role === role)
    && (when === 'all' || now - new Date(item.at) <= Number(when) * DAY_MS)
    && (!words || item.text.toLowerCase().includes(words)))
  const shown = filtered.slice(0, limit)
  const filtering = kind !== 'all' || role !== 'all' || when !== 'all' || words

  return (
    <ListPanel
      title="Recent activity"
      shown={shown.length}
      controls={(
        <>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <span className="sr-only">Search the activity</span>
            <input
              type="search"
              value={query}
              onChange={(event) => change(setQuery)(event.target.value)}
              placeholder="Search names, food…"
              className="w-44 rounded-md border border-gray-300 bg-white px-2 py-1.5 text-sm"
            />
          </label>
          <FilterSelect label="What" value={kind} onChange={change(setKind)} options={KIND_FILTERS} />
          <FilterSelect label="Who" value={role} onChange={change(setRole)} options={ROLE_FILTERS} />
          <FilterSelect label="When" value={when} onChange={change(setWhen)} options={WHEN_FILTERS} />
        </>
      )}
    >
      {activity.length === 0 && <PanelEmpty title="Nothing has happened yet." />}
      {activity.length > 0 && filtered.length === 0 && (
        <div className="px-5 py-6 text-sm text-gray-500">
          Nothing matches these filters.{' '}
          <button
            type="button"
            onClick={() => { setKind('all'); setRole('all'); setWhen('all'); setQuery(''); setLimit(PAGE) }}
            className="font-medium text-emerald-700 hover:underline"
          >
            Clear filters
          </button>
        </div>
      )}
      {shown.length > 0 && (
        <RowList columns={ACTIVITY_COLUMNS} headings={['', 'What happened', 'Who', 'When']}>
          {shown.map((item, index) => (
            <Row key={`${item.kind}-${item.at}-${index}`} columns={ACTIVITY_COLUMNS}>
              <span aria-hidden="true">{ACTIVITY_ICONS[item.kind] || '•'}</span>
              <span className="text-gray-900">{item.text}</span>
              <span className="text-gray-600">{ROLE_LABELS[item.role] || item.role}</span>
              <span className="text-gray-600">{formatDhaka(item.at, { dateStyle: 'medium', timeStyle: 'short' })}</span>
            </Row>
          ))}
        </RowList>
      )}
      {filtered.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-100 px-5 py-3 text-xs text-gray-500">
          <span>
            Showing {shown.length} of {filtered.length}{filtering ? ' matching' : ''} · the latest 25 of each kind are kept here
          </span>
          {filtered.length > shown.length && (
            <button type="button" onClick={() => setLimit((n) => n + PAGE)} className="font-medium text-emerald-700 hover:underline">
              Show {Math.min(PAGE, filtered.length - shown.length)} more
            </button>
          )}
        </div>
      )}
    </ListPanel>
  )
}
