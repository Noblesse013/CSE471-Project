import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelError, PanelNote, PRIMARY_BUTTON, Row, RowActions, RowList,
  SECONDARY_BUTTON, StatTiles,
} from '../components/Dashboard.jsx'
import ActiveEventLimit from '../components/ActiveEventLimit.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { EVENT_TYPE_LABELS, formatDhaka } from '../lib/events.js'
import { UPGRADE_PATH, useActiveEventLimit } from '../lib/plans.js'

// Each filter (and count tile) picks events by when they are or by status.
const GROUPS = {
  upcoming: (event) => event.when === 'upcoming',
  past: (event) => event.when === 'past',
  draft: (event) => event.status === 'draft',
  completed: (event) => event.status === 'completed',
  cancelled: (event) => event.status === 'cancelled',
}

const TILES = [
  { key: 'upcoming', label: 'Upcoming', hint: 'Still to happen', tone: 'text-emerald-700' },
  { key: 'draft', label: 'Drafts', hint: 'Not published yet', tone: 'text-amber-700' },
  { key: 'completed', label: 'Completed', hint: 'Held and closed', tone: 'text-blue-700' },
  { key: 'cancelled', label: 'Cancelled', hint: 'Called off', tone: 'text-gray-900' },
]

const FILTERS = [
  { value: 'all', label: 'All events' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'draft', label: 'Drafts' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
]

const COLUMNS = 'md:grid-cols-[minmax(0,1.3fr)_11rem_minmax(0,1fr)_6rem_8rem_7rem]'
const SHORT = { dateStyle: 'medium', timeStyle: 'short' }

// The host's dashboard (/dashboard/host): their own events, upcoming and past.
export default function MyEventsPage() {
  const { user } = useAuth()
  const location = useLocation()
  const notice = location.state && location.state.notice
  const [events, setEvents] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [filter, setFilter] = useState('all')
  // "2 of 3 active events" (#70). At the limit, the Create button becomes an Upgrade link.
  const activeLimit = useActiveEventLimit()
  const atLimit = Boolean(activeLimit && !activeLimit.canCreate)

  useEffect(() => {
    let active = true
    Promise.all([api('/api/events?when=upcoming'), api('/api/events?when=past')]).then(
      ([upcoming, past]) => {
        if (!active) return
        // Upcoming first (soonest first, as the server sends them), then past ones.
        setEvents([
          ...upcoming.data.map((event) => ({ ...event, when: 'upcoming' })),
          ...past.data.map((event) => ({ ...event, when: 'past' })),
        ])
        setLoadError('')
      },
      (error) => active && setLoadError(error.message),
    )
    return () => { active = false }
  }, [attempt])

  const count = (key) => (events || []).filter(GROUPS[key]).length
  const shown = (events || []).filter((event) => filter === 'all' || GROUPS[filter](event))

  return (
    <DashboardPage
      eyebrow="Event Host dashboard"
      title={`Hello, ${user.name}`}
      subtitle="Plan your events, send invitations and follow the replies. All times are Dhaka time (BST)."
      actions={(
        <>
          {/* Leftovers shared from completed events (#24): who reserved them, edit or delete. */}
          <Link to="/food/mine" className={SECONDARY_BUTTON}>My food posts</Link>
          <Link to="/reports" className={SECONDARY_BUTTON}>All-events report</Link>
          {atLimit
            ? <Link to={UPGRADE_PATH} className={PRIMARY_BUTTON}>Upgrade plan</Link>
            : <Link to="/events/new" className={PRIMARY_BUTTON}>+ Create event</Link>}
        </>
      )}
    >
      <Notice>{notice}</Notice>
      <ActiveEventLimit limit={activeLimit} className="mt-6" />

      <StatTiles tiles={TILES.map((tile) => ({ ...tile, value: events ? count(tile.key) : null }))} />

      <ListPanel
        title="My events"
        shown={events ? shown.length : null}
        controls={<FilterSelect value={filter} onChange={setFilter} options={FILTERS} />}
      >
        {loadError && <PanelError what="your events" error={loadError} onRetry={() => setAttempt((n) => n + 1)} />}
        {!events && !loadError && <PanelNote>Loading your events…</PanelNote>}
        {events && events.length === 0 && (
          <PanelEmpty title="No events yet">
            <Link to="/events/new" className="font-medium text-emerald-700 underline">Create your first event</Link>.
          </PanelEmpty>
        )}
        {events && events.length > 0 && shown.length === 0 && <PanelNote>No events here.</PanelNote>}

        {shown.length > 0 && (
          <RowList columns={COLUMNS} headings={['Event', 'Date', 'Venue', 'Guests', 'Status', 'Actions']}>
            {shown.map((event) => (
              <Row key={event._id} columns={COLUMNS}>
                <span>
                  <span className="block font-semibold text-gray-900">{event.title}</span>
                  <span className="text-gray-600">{EVENT_TYPE_LABELS[event.eventType] || event.eventType}</span>
                </span>
                <span className="text-gray-700">{formatDhaka(event.eventDate, SHORT)}</span>
                <span className="truncate text-gray-700" title={`${event.venue}, ${event.division}`}>{event.venue}, {event.division}</span>
                <span className="text-gray-700">{event.guestCount}</span>
                <span><StatusBadge status={event.status} /></span>
                <RowActions>
                  <Link to={`/events/${event._id}`} className="font-medium text-emerald-700 hover:underline">Open event →</Link>
                  <Link to={`/events/${event._id}/guests`} className="text-emerald-700 hover:underline">Guest list</Link>
                  <Link to={`/events/${event._id}/report`} className="text-emerald-700 hover:underline">Report</Link>
                </RowActions>
              </Row>
            ))}
          </RowList>
        )}
      </ListPanel>
    </DashboardPage>
  )
}
