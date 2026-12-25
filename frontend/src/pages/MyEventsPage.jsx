import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { BentoGrid, BigTile, Strip, Tile } from '../components/Bento.jsx'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelError, PanelNote, PRIMARY_BUTTON, SECONDARY_BUTTON,
} from '../components/Dashboard.jsx'
import ActiveEventLimit from '../components/ActiveEventLimit.jsx'
import { EventAlerts } from '../components/EventInsights.jsx'
import { Ticker } from '../components/Festive.jsx'
import { JourneyMeter } from '../components/Journey.jsx'
import { Countdown } from '../components/Motion.jsx'
import MyPlanBox from '../components/MyPlanBox.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { dayWord, daysAway, hostBento } from '../lib/dashboards.js'
import { hostAlerts } from '../lib/eventInsights.js'
import { EVENT_TYPE_LABELS, formatDhaka, placeOf } from '../lib/events.js'
import { eventTheme, eventThemeStyle } from '../lib/eventThemes.js'
import { eventJourney } from '../lib/journey.js'
import { UPGRADE_PATH, useActiveEventLimit } from '../lib/plans.js'
import { useNow } from '../lib/useNow.js'

// Each filter picks events by when they are or by status.
const GROUPS = {
  upcoming: (event) => event.when === 'upcoming',
  past: (event) => event.when === 'past',
  draft: (event) => event.status === 'draft',
  completed: (event) => event.status === 'completed',
  cancelled: (event) => event.status === 'cancelled',
}

const FILTERS = [
  { value: 'all', label: 'All events' },
  { value: 'upcoming', label: 'Upcoming' },
  { value: 'past', label: 'Past' },
  { value: 'draft', label: 'Drafts' },
  { value: 'completed', label: 'Completed' },
  { value: 'cancelled', label: 'Cancelled' },
]

const clock = (date) => formatDhaka(date, { hour: 'numeric', minute: '2-digit', hour12: true })

// The host's dashboard (/dashboard/host): their own events, upcoming and past.
export default function MyEventsPage() {
  const { user } = useAuth()
  const location = useLocation()
  const notice = location.state && location.state.notice
  const [events, setEvents] = useState(null)
  const [loadError, setLoadError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [filter, setFilter] = useState('all')
  const [spentByEvent, setSpentByEvent] = useState({})
  const now = useNow()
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

  useEffect(() => {
    if (!events) return
    let active = true
    const tracked = events.filter((event) => event.when === 'upcoming' && event.status !== 'cancelled' && event.status !== 'completed')
    Promise.all(tracked.map((event) => api(`/api/events/${event._id}/expenses`).then(
      ({ budget }) => [event._id, budget && typeof budget.spent === 'number' ? budget.spent : null],
      () => [event._id, null],
    ))).then((pairs) => {
      if (active) setSpentByEvent(Object.fromEntries(pairs))
    })
    return () => { active = false }
  }, [events])

  const bento = events ? hostBento(events) : null
  const alerts = events ? hostAlerts(events, { spentByEvent, now }) : []
  const lastCompleted = (events || []).find((event) => event.status === 'completed')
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
      <EventAlerts alerts={alerts} />

      <BentoGrid label="Your events at a glance">
        <NextEvent bento={bento} />
        <Tile label="Upcoming" value={bento ? bento.upcoming : '–'} hint="Still to happen" />
        <Tile label="Drafts" value={bento ? bento.drafts : '–'} hint="Not published yet" warn={Boolean(bento && bento.drafts)} />
        <Tile label="Guests coming" value={bento ? bento.attending : '–'} hint="Said yes, upcoming events" />
        <Tile label="Completed" value={bento ? bento.completed : '–'} hint="Held and closed" />
        <Strip dot={Boolean(lastCompleted)}>
          {lastCompleted ? (
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span>Food left over from <span className="font-semibold">{lastCompleted.title}</span>? Share it with an orphanage nearby.</span>
              <Link to={`/events/${lastCompleted._id}`} className="link">Share leftovers →</Link>
            </span>
          ) : 'After an event is completed, you can share its leftover food with orphanages from the event page.'}
        </Strip>
      </BentoGrid>

      {events && events.length > 0 && <Ticker items={tickerWords(events, bento)} className="mt-8 rounded-[12px] border-x-2" />}

      <MyPlanBox />

      <ListPanel
        title="My events"
        shown={events ? shown.length : null}
        controls={<FilterSelect value={filter} onChange={setFilter} options={FILTERS} />}
      >
        {loadError && <PanelError what="your events" error={loadError} onRetry={() => setAttempt((n) => n + 1)} />}
        {!events && !loadError && <PanelNote>Loading your events…</PanelNote>}
        {events && events.length === 0 && (
          <PanelEmpty title="No events yet">
            <Link to="/events/new" className="link">Create your first event</Link>.
          </PanelEmpty>
        )}
        {events && events.length > 0 && shown.length === 0 && <PanelNote>No events here.</PanelNote>}

        {shown.length > 0 && (
          <ul className="stagger divide-y-2 divide-dashed divide-ink/15">
            {shown.map((event) => <EventCard key={event._id} event={event} />)}
          </ul>
        )}
      </ListPanel>
    </DashboardPage>
  )
}

// The scrolling band on the dashboard: the numbers above, said out loud, and each upcoming
// event's progress. Decoration only (the same facts are in the tiles and the list).
function tickerWords(events, bento) {
  const words = [`${bento.upcoming} upcoming`, `${bento.attending} guests coming`]
  if (bento.drafts) words.push(`${bento.drafts} ${bento.drafts === 1 ? 'draft' : 'drafts'} to publish`)
  if (bento.next) words.push(`Next up: ${bento.next.title} ${daysAway(bento.next.eventDate) || ''}`.trim())
  events
    .filter((event) => event.when === 'upcoming' && event.status !== 'cancelled')
    .slice(0, 4)
    .forEach((event) => {
      const journey = eventJourney(event)
      words.push(`${event.title}: ${journey.done}/${journey.total} steps`)
    })
  if (bento.completed) words.push(`${bento.completed} held`)
  return words
}

// The big tile: the next event, when it is, and who is coming.
function NextEvent({ bento }) {
  if (!bento) return <BigTile title="Next event" value="–" />
  const event = bento.next
  if (!event) {
    return <BigTile title="Next event" detail="No upcoming event yet." action={{ to: '/events/new', label: 'Create an event' }} />
  }
  const rsvp = event.rsvpSummary || {}
  return (
    <BigTile
      title={`Next event · ${daysAway(event.eventDate) || 'soon'}`}
      action={{ to: `/events/${event._id}`, label: 'Open event' }}
    >
      <p className="font-display text-3xl leading-tight [text-shadow:3px_3px_0_var(--color-ink)]">{event.title}</p>
      <p className="mt-1 text-sm text-brand-50">
        {dayWord(event.eventDate)}, {clock(event.eventDate)} · {event.venue}
      </p>
      <div className="mt-4"><Countdown to={event.eventDate} light /></div>
      <p className="mt-3 text-sm font-semibold">
        {event.status === 'draft'
          ? 'Draft: add an invitation and publish it so guests can reply.'
          : `${rsvp.attending || 0} coming · ${rsvp.maybe || 0} maybe · ${rsvp.awaitingReply || 0} not replied yet`}
      </p>
    </BigTile>
  )
}

// One event as a ticket: a stub in the colour of its kind, a calendar-style date, the title,
// where, the replies so far, and how far along its journey it is.
function EventCard({ event }) {
  const rsvp = event.rsvpSummary || {}
  const showReplies = event.when === 'upcoming' && event.status === 'published'
  return (
    <li style={eventThemeStyle(event)} className="ticket-edge flex gap-4 py-5 pr-5 pl-7 transition-colors hover:bg-butter/40 sm:pr-6 sm:pl-8">
      <div
        aria-hidden="true"
        style={{ backgroundColor: eventTheme(event).soft }}
        className="flex h-16 w-14 shrink-0 -rotate-2 flex-col items-center justify-center rounded-[10px] border-2 border-ink text-ink shadow-[2px_2px_0_var(--color-ink)] transition-transform hover:rotate-3"
      >
        <span className="text-[11px] font-extrabold tracking-wide uppercase">{formatDhaka(event.eventDate, { month: 'short' })}</span>
        <span className="font-display text-2xl leading-none">{formatDhaka(event.eventDate, { day: 'numeric' })}</span>
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h3 className="text-base font-semibold text-ink sm:text-lg">
            <Link to={`/events/${event._id}`} className="hover:text-brand-700">{event.title}</Link>
          </h3>
          <StatusBadge status={event.status} />
        </div>
        <p className="mt-0.5 text-sm text-gray-600">
          {EVENT_TYPE_LABELS[event.eventType] || event.eventType} · {dayWord(event.eventDate)}, {clock(event.eventDate)}
          <span className="hidden sm:inline"> · </span>
          <span className="block truncate sm:inline" title={placeOf(event)}>{placeOf(event)}</span>
        </p>
        <p className="mt-1 text-sm text-gray-800">
          {showReplies
            ? <><span className="font-semibold">{rsvp.attending || 0} coming</span> of {event.guestCount} invited · {rsvp.awaitingReply || 0} not replied</>
            : <>{event.guestCount} guests</>}
        </p>
        {event.when === 'upcoming' && <JourneyMeter event={event} />}
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
          <Link to={`/events/${event._id}`} className="link">Open event →</Link>
          <Link to={`/events/${event._id}/guests`} className="link">Guest list</Link>
          <Link to={`/events/${event._id}/report`} className="link">Report</Link>
        </div>
      </div>
    </li>
  )
}
