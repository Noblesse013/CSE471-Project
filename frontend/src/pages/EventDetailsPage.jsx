import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import AiBudgetOptions from '../components/AiBudgetOptions.jsx'
import AiFoodPlan from '../components/AiFoodPlan.jsx'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import EventFinance from '../components/EventFinance.jsx'
import EventLeftovers from '../components/EventLeftovers.jsx'
import EventStatusActions from '../components/EventStatusActions.jsx'
import { EventAlerts, EventKpis } from '../components/EventInsights.jsx'
import { Bunting } from '../components/Festive.jsx'
import { JourneyTracker } from '../components/Journey.jsx'
import { Burst, TypeSticker } from '../components/Stickers.jsx'
import { Polaroid } from '../components/Photo.jsx'
import { EVENT_PHOTOS } from '../lib/photos.js'
import ThemeDecor from '../components/ThemeDecor.jsx'
import ThemePicker from '../components/ThemePicker.jsx'
import { eventTheme, eventThemeStyle, suggestedTheme } from '../lib/eventThemes.js'
import InvitationPanel from '../components/InvitationPanel.jsx'
import { DietarySummaryCard, MenuDiets } from '../components/DietarySection.jsx'
import MenuBudget from '../components/MenuBudget.jsx'
import { AnimatedNumber, Countdown, PageLoading } from '../components/Motion.jsx'
import { Notice } from '../components/Dashboard.jsx'
import StatusBadge from '../components/StatusBadge.jsx'
import { api } from '../lib/api.js'
import { useDietaryTags } from '../lib/dietaryTags.js'
import { eventAlerts } from '../lib/eventInsights.js'
import { daysAway } from '../lib/dashboards.js'
import { EVENT_TYPE_LABELS, LOCKED_STATUSES, formatDhaka, formatTaka, placeOf } from '../lib/events.js'
import { useActiveSection } from '../lib/useActiveSection.js'
import { useNow } from '../lib/useNow.js'

export default function EventDetailsPage() {
  const { id } = useParams()
  const navigate = useNavigate()
  const location = useLocation()
  const [event, setEvent] = useState(null)
  const [loadError, setLoadError] = useState(null)
  // `n` counts the messages, so the same words shown twice ("Menu saved.") pop up again.
  const [notice, setNoticeState] = useState(() => ({ text: location.state && location.state.notice, n: 0 }))
  const setNotice = (text) => setNoticeState((old) => ({ text, n: old.n + 1 }))
  const [foodPlan, setFoodPlan] = useState(undefined)
  const [budget, setBudget] = useState(null)
  const [budgetLoaded, setBudgetLoaded] = useState(false)
  const [financesKey, setFinancesKey] = useState(0)
  // The invitation link only comes with GET /api/events/:id (owner only), so it's kept apart from
  // `event`, which other actions replace with their own responses.
  const [sharePath, setSharePath] = useState(null)
  const diets = useDietaryTags()
  const now = useNow()
  const [themeOpen, setThemeOpen] = useState(false)
  const activeSection = useActiveSection(PAGE_SECTIONS.map((item) => item.id), Boolean(event))

  useEffect(() => {
    let active = true
    api(`/api/events/${id}`).then(
      ({ data }) => {
        if (!active) return
        setEvent(data)
        setSharePath(data.sharePath || null)
      },
      (error) => active && setLoadError(error),
    )
    return () => { active = false }
  }, [id])

  useEffect(() => {
    if (!event) return
    let active = true
    api(`/api/events/${id}/food-plan`).then(
      ({ data }) => active && setFoodPlan(data),
      () => active && setFoodPlan(null),
    )
    return () => { active = false }
  }, [event, id])

  useEffect(() => {
    if (!event) return
    let active = true
    api(`/api/events/${id}/expenses`).then(
      ({ budget: summary }) => {
        if (!active) return
        setBudget(summary || null)
        setBudgetLoaded(true)
      },
      () => {
        if (!active) return
        setBudget(null)
        setBudgetLoaded(true)
      },
    )
    return () => { active = false }
  }, [event, id, financesKey])

  // The new theme shows at once; if saving fails, the old one comes back with the reason.
  async function changeTheme(theme) {
    const before = event
    setEvent({ ...event, theme })
    try {
      const { data } = await api(`/api/events/${id}`, { method: 'PATCH', body: { theme } })
      setEvent(data)
      setNotice(`Theme changed to ${eventTheme(data).label}.`)
    } catch (error) {
      setEvent(before)
      setNotice(error.message)
    }
  }

  async function decideFoodPlan(action) {
    try {
      const path = action === 'accept'
        ? `/api/events/${id}/food-plan`
        : `/api/events/${id}/food-plan/reject`
      const method = action === 'accept' ? 'PATCH' : 'POST'
      const { data, message } = await api(path, { method, body: {} })
      setFoodPlan(data)
      setNotice(message)
    } catch (error) {
      setNotice(error.message)
    }
  }

  if (loadError) {
    const notFound = loadError.code === 'EVENT_NOT_FOUND' || loadError.code === 'INVALID_ID'
    return (
      <main className="page-narrow">
        <Link to="/dashboard/host" className="link text-sm">← My events</Link>
        <h1 className="mt-4 text-xl font-semibold text-gray-900">{notFound ? 'Event not found' : 'Couldn’t load the event'}</h1>
        <p className="mt-2 text-gray-600">{notFound ? 'It may have been deleted, or it belongs to another host.' : loadError.message}</p>
      </main>
    )
  }
  if (!event) return <PageLoading />

  const locked = LOCKED_STATUSES.includes(event.status)
  const rsvp = event.rsvpSummary
  const theme = eventTheme(event)
  const stamp = countdownWords(event, now)

  return (
    <main className="page event-themed" style={eventThemeStyle(event)} data-theme={theme.value}>
      {/* The whole page takes the theme's colours (lib/eventThemes.js); the host can change it. */}
      <div aria-hidden="true" className="event-wash" />
      <Link to="/dashboard/host" className="link text-sm">← My events</Link>

      <Notice key={notice.n}>{notice.text}</Notice>

      {/* The banner takes the theme's colours, sticker and moving decorations. */}
      <header className="event-banner page-enter mt-5">
        <ThemeDecor key={theme.value} theme={theme} />
        <Bunting count={32} className="border-t-0" />
        <div className="relative grid gap-6 px-5 pt-3 pb-6 sm:px-8 md:grid-cols-[minmax(0,1fr)_14rem] md:items-center">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <p className="eyebrow">{EVENT_TYPE_LABELS[event.eventType] || event.eventType}</p>
              <StatusBadge status={event.status} />
            </div>
            <h1 className="page-title mt-3">{event.title}</h1>
            <ul className="mt-4 flex flex-wrap gap-2 text-sm">
              <li className="chip bg-paper py-1 text-sm">{formatDhaka(event.eventDate)}</li>
              <li className="chip bg-paper py-1 text-sm">{placeOf(event)}</li>
              <li className="chip bg-paper py-1 text-sm">{event.guestCount} guests</li>
              {stamp.text && <li className="chip bg-marigold py-1 text-sm md:hidden">{stamp.text}</li>}
            </ul>
            {/* Ticks down to the day; gone once it has started, or if the event is cancelled. */}
            {!['cancelled', 'completed'].includes(event.status) && new Date(event.eventDate).getTime() > now && (
              <div className="mt-4">
                <p className="mb-1.5 text-xs font-extrabold tracking-wider text-ink/70 uppercase">Time to go</p>
                <Countdown to={event.eventDate} />
              </div>
            )}
          </div>
          <div aria-hidden="true" className="relative hidden h-44 md:block">
            <Polaroid
              srcs={EVENT_PHOTOS[event.eventType] || EVENT_PHOTOS.other}
              className="absolute top-1 right-0 w-44 rotate-3"
              fallback={<TypeSticker name={theme.sticker} className="pop-hover absolute top-0 right-0 w-28" />}
            />
            <TypeSticker key={theme.value} name={theme.sticker} className="pop-hover absolute -top-7 -right-5 z-10 w-14" />
            <Burst className="absolute bottom-0 left-0 h-[7.5rem] w-[7.5rem] -rotate-12" colour="#fffdf7">
              <span className="block text-2xl">{stamp.big}</span>
              {stamp.small && <span className="mt-0.5 block text-[9px] tracking-wide">{stamp.small}</span>}
            </Burst>
          </div>
        </div>
        <div id="event-actions" className="relative flex flex-wrap items-center gap-2 border-t-2 border-ink bg-paper/90 px-5 py-3 sm:gap-3 sm:px-8">
          <EventStatusActions event={event} onChanged={(updated, message) => { setEvent(updated); setNotice(message) }} />
          {event.status === 'completed' && (
            <Link
              to={`/food/new?eventId=${id}`}
              className="btn btn-primary"
            >
              Share leftover food
            </Link>
          )}
          <Link to={`/events/${id}/report`} className="btn btn-secondary">
            Report
          </Link>
          {!locked && (
            <>
              <Link to={`/events/${id}/edit`} className="btn btn-secondary">
                Edit
              </Link>
              <DeleteButton event={event} onCancelled={(updated, message) => { setEvent(updated); setNotice(message) }} navigate={navigate} />
              <button
                type="button"
                onClick={() => setThemeOpen((open) => !open)}
                aria-expanded={themeOpen}
                aria-controls="theme-panel"
                className="btn btn-secondary sm:ml-auto"
              >
                <span aria-hidden="true" className="inline-block h-3.5 w-3.5 rounded-full border-2 border-ink" style={{ background: theme.type }} />
                {`Theme: ${theme.label}`}
              </button>
            </>
          )}
        </div>
      </header>

      {themeOpen && !locked && (
        <section id="theme-panel" aria-labelledby="theme-panel-title" className="card rise mt-4 p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="theme-panel-title" className="section-title">Pick a theme</h2>
            <button type="button" onClick={() => setThemeOpen(false)} className="link text-sm">Done</button>
          </div>
          <p className="mt-1 text-sm text-gray-600">Changes this event's colours and decorations right away. Guests' invitation designs stay as they are.</p>
          <p className="mt-1 text-sm text-gray-600">
            {event.theme
              ? 'You picked this theme.'
              : 'Matched to this event automatically, from its type and title.'}
            {event.theme && (
              <>
                {' '}
                <button type="button" onClick={() => changeTheme(null)} className="link">Match the event automatically</button>
              </>
            )}
          </p>
          <div className="mt-4">
            <ThemePicker legend="Theme" value={theme.value} suggested={suggestedTheme(event)} onChange={changeTheme} />
          </div>
        </section>
      )}

      {event.status === 'cancelled' && event.cancellationReason && (
        <p className="alert alert-error mt-4">Cancelled: {event.cancellationReason}</p>
      )}

      <JourneyTracker event={event} now={now} />

      <EventKpis event={event} spent={budget ? budget.spent : null} spentLoaded={budgetLoaded} foodPlan={foodPlan} />
      <EventAlerts alerts={eventAlerts(event, { spent: budget ? budget.spent : null, now })} />

      {/* Two columns on wide screens: the work on the left, the facts and replies beside it. */}
      <div className="mt-2 grid gap-x-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="reveal-children min-w-0">
          {event.status === 'completed' && <EventLeftovers event={event} />}

          <InvitationPanel
            event={event}
            sharePath={sharePath}
            locked={locked}
            onLinkChanged={(path, message) => { setSharePath(path); setNotice(message) }}
          />

          {foodPlan && foodPlan.needsUpdate && !locked && (
            <section role="alert" className="alert alert-warn mt-8 p-5">
              <h2 className="font-semibold text-amber-950">Guest count changed</h2>
              <p className="mt-1 text-sm text-amber-900">
                The confirmed/replied attendance suggests a plan for {foodPlan.headcount} guests.
                Estimated cost: {formatTaka(foodPlan.totalEstimatedCost)}.
              </p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => decideFoodPlan('accept')} className="btn btn-primary btn-sm">Accept</button>
                <button type="button" onClick={() => decideFoodPlan('reject')} className="btn btn-secondary btn-sm">Reject</button>
              </div>
            </section>
          )}

          <MenuBudget
            event={event}
            locked={locked}
            onSaved={(updated, message) => { setEvent(updated); setNotice(message) }}
          />

          {!locked && (
            <>
              <AiFoodPlan event={event} onApplied={(updated, message) => { setEvent(updated); setNotice(message) }} />
              <AiBudgetOptions event={event} onApplied={(updated, message) => { setEvent(updated); setNotice(message) }} />
            </>
          )}
          <EventFinance event={event} onFinancesChanged={() => setFinancesKey((key) => key + 1)} />

          <DietarySummaryCard summary={event.dietarySummary} hasMenu={event.menu.length > 0} />
          <MenuDiets
            event={event}
            tags={diets.tags}
            locked={locked}
            onSaved={(updated, message) => { setEvent(updated); setNotice(message) }}
          />
        </div>

        <aside className="rise order-first lg:order-none" style={{ '--i': 2 }} aria-label="Event facts">
          <div className="flex h-full flex-col gap-6 pt-8">
            <dl className="card grid grid-cols-2 gap-x-4 px-5 py-2 lg:grid-cols-1 lg:py-0">
              <Detail label="When (Dhaka time)">{formatDhaka(event.eventDate)}</Detail>
              <Detail label="Where">{placeOf(event)}</Detail>
              <Detail label="Guests expected">{event.guestCount}</Detail>
              <Detail label="Budget">{formatTaka(event.budget)}</Detail>
              <Detail label="Organizers">{event.organizers.join(', ')}</Detail>
              <Detail label="Created">{formatDhaka(event.createdAt, { dateStyle: 'medium', timeStyle: 'short' })}</Detail>
            </dl>

            {/* Only the replies and the jump links follow the page; the facts above scroll away. */}
            <div className="space-y-6 lg:sticky lg:top-24">
            <section className="card p-5" aria-labelledby="rsvp-heading">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 id="rsvp-heading" className="section-title">Replies</h2>
                <Link to={`/events/${id}/guests`} className="link text-sm">
                  Guest list ({rsvp.replies}) →
                </Link>
              </div>
              <RepliesBreakdown rsvp={rsvp} />
              <p className="mt-3 text-xs text-gray-500">Counted in people, including the guests each reply brings.</p>
            </section>

            <nav aria-label="On this page" className="hidden lg:block">
              <p className="eyebrow ml-3">On this page</p>
              <ul className="mt-2 space-y-0.5 text-sm">
                {PAGE_SECTIONS.filter((item) => !item.unlocked || !locked).map((item) => (
                  <li key={item.id}>
                    <a
                      href={`#${item.id}`}
                      aria-current={activeSection === item.id ? 'location' : undefined}
                      className={`relative block rounded-lg px-3 py-1.5 transition-colors ${
                        activeSection === item.id ? 'bg-butter font-bold text-ink' : 'font-medium text-gray-700 hover:bg-sand hover:text-ink'
                      }`}
                    >
                      <span
                        aria-hidden="true"
                        className={`absolute top-1.5 bottom-1.5 left-0 w-1 rounded-full bg-brand-500 transition-opacity ${activeSection === item.id ? 'opacity-100' : 'opacity-0'}`}
                      />
                      {item.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>
            </div>
          </div>
        </aside>
      </div>
    </main>
  )
}

// The words on the banner's stamp: "17 / days to go", "Today", "Held". `text` is the same as one
// line, for the small screens that show a chip instead.
function countdownWords(event, now) {
  if (event.status === 'cancelled') return { big: '✕', small: 'cancelled', text: '' }
  if (event.status === 'completed') return { big: 'Held', small: '', text: '' }
  const away = daysAway(event.eventDate, now)
  if (away === 'today') return { big: 'Today', small: 'it’s the day', text: 'Today!' }
  if (away === 'tomorrow') return { big: '1', small: 'day to go', text: 'Tomorrow!' }
  const days = Number((away.match(/\d+/) || [])[0])
  if (days) return { big: String(days), small: 'days to go', text: `${days} days to go` }
  return { big: 'Done?', small: 'mark it held', text: '' }
}

// Jump links in the sidebar; the ids are the headings of the sections above.
const PAGE_SECTIONS = [
  { id: 'invitation-heading', label: 'Invitation' },
  { id: 'menu-budget-heading', label: 'Menu and budget' },
  { id: 'ai-food-heading', label: 'AI food plan', unlocked: true },
  { id: 'ai-budget-heading', label: 'Compare budgets', unlocked: true },
  { id: 'finance-heading', label: 'Money' },
  { id: 'diet-heading', label: 'Dietary needs' },
]

function Detail({ label, children }) {
  return (
    <div className="min-w-0 py-2.5 lg:border-b lg:border-gray-100 lg:py-3 lg:last:border-0">
      <dt className="text-xs text-gray-500">{label}</dt>
      <dd className="mt-0.5 text-sm font-medium text-gray-900">{children}</dd>
    </div>
  )
}

// Replies as one bar split into coming / maybe / not coming, over a grey track for no reply yet.
// The four tiles under it are the legend and the numbers; pointing at a tile or a part of the bar
// lights up the other.
const REPLY_PARTS = [
  { key: 'attending', label: 'Coming', colour: '#c0105e' },
  { key: 'maybe', label: 'Maybe', colour: '#f09a00' },
  { key: 'declined', label: 'Not coming', colour: '#009a97' },
  { key: 'awaitingReply', label: 'No reply yet', colour: null },
]

function RepliesBreakdown({ rsvp }) {
  const [active, setActive] = useState(null)
  const total = REPLY_PARTS.reduce((sum, part) => sum + (rsvp[part.key] || 0), 0)
  const share = (n) => (total ? Math.round((n / total) * 100) : 0)
  const replied = REPLY_PARTS.filter((part) => part.colour && rsvp[part.key] > 0)

  return (
    <div className="mt-4" onMouseLeave={() => setActive(null)}>
      <div
        role="img"
        aria-label={REPLY_PARTS.map((part) => `${part.label} ${rsvp[part.key] || 0}`).join(', ')}
        className="flex h-4 gap-[2px] overflow-hidden rounded-[6px] border-2 border-ink bg-sand"
      >
        {replied.map((part) => (
          <span
            key={part.key}
            onMouseEnter={() => setActive(part.key)}
            title={`${part.label}: ${rsvp[part.key]} (${share(rsvp[part.key])}%)`}
            className={`bar-grow block h-full rounded-[4px] transition-opacity duration-150 ${active && active !== part.key ? 'opacity-35' : ''}`}
            style={{ width: `${(rsvp[part.key] / (total || 1)) * 100}%`, minWidth: '6px', backgroundColor: part.colour }}
          />
        ))}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {REPLY_PARTS.map((part) => (
          <div
            key={part.key}
            onMouseEnter={() => setActive(part.key)}
            className={`rounded-xl px-3 py-2.5 transition-[background-color,box-shadow] duration-150 ${
              active === part.key ? 'bg-butter shadow-[2px_2px_0_var(--color-ink)] ring-2 ring-ink' : 'bg-sand/70'
            }`}
          >
            <p className="font-display text-2xl text-ink"><AnimatedNumber value={rsvp[part.key] || 0} /></p>
            <p className="flex items-center gap-1.5 text-xs text-gray-600">
              <span
                aria-hidden="true"
                className="h-2 w-2 shrink-0 rounded-full"
                style={part.colour ? { backgroundColor: part.colour } : { backgroundColor: '#f8ecd3', boxShadow: 'inset 0 0 0 1.5px #3a144e' }}
              />
              {part.label}
              <span className="ml-auto tabular-nums text-gray-500">{share(rsvp[part.key] || 0)}%</span>
            </p>
          </div>
        ))}
      </div>
    </div>
  )
}

// A draft nobody replied to is really deleted. Anything else is cancelled instead, so guests'
// replies are kept (the backend decides; the dialog explains which will happen).
function DeleteButton({ event, onCancelled, navigate }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const willDelete = event.status === 'draft' && event.rsvpSummary.replies === 0

  async function confirm() {
    setBusy(true)
    setError('')
    try {
      const body = !willDelete && reason.trim() ? { reason: reason.trim() } : {}
      const { data, message } = await api(`/api/events/${event._id}`, { method: 'DELETE', body })
      if (data.deleted) {
        navigate('/dashboard/host', { replace: true, state: { notice: message } })
        return
      }
      setOpen(false)
      setBusy(false)
      onCancelled(data, message)
    } catch (err) {
      setError(err.code === 'STATUS_CHANGED' || err.code === 'EVENT_CHANGED'
        ? 'This event was changed somewhere else. Reload the page and try again.'
        : err.message)
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => { setError(''); setOpen(true) }}
        className="btn btn-danger"
      >
        Delete
      </button>
      <ConfirmDialog
        open={open}
        title={willDelete ? 'Delete this event?' : 'Cancel this event instead?'}
        confirmLabel={willDelete ? 'Delete event' : 'Cancel event'}
        danger
        busy={busy}
        onConfirm={confirm}
        onCancel={() => setOpen(false)}
      >
        {willDelete ? (
          <p>
            <strong>{event.title}</strong> will be deleted for good, together with its expenses and contributions.
            This can&apos;t be undone.
          </p>
        ) : (
          <>
            <p>
              {event.rsvpSummary.replies > 0
                ? `${event.rsvpSummary.replies} ${event.rsvpSummary.replies === 1 ? 'guest has' : 'guests have'} already replied`
                : 'This event is already published'}
              , so it can&apos;t be deleted. It will be <strong>cancelled</strong> instead, and the replies are kept.
            </p>
            <label className="block">
              <span className="text-sm font-medium text-gray-800">Reason (optional, guests may see it)</span>
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                maxLength={300}
                disabled={busy}
                className="input mt-1"
              />
            </label>
          </>
        )}
        {error && <p role="alert" className="text-red-700">{error}</p>}
      </ConfirmDialog>
    </>
  )
}
