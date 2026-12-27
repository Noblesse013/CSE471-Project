// An event's journey, from created to leftovers shared, so a host can see at a glance what is
// done and what to do next. Worked out from the event alone (the list and the event page both
// have these fields), so the dashboard rows and the event page always agree.

export const JOURNEY_STEPS = [
  { key: 'created', label: 'Created', todo: 'Create the event' },
  { key: 'invitation', label: 'Invitation', todo: 'Design the invitation, with a reply deadline' },
  { key: 'menu', label: 'Menu', todo: 'Plan the menu (or ask the AI for one)' },
  { key: 'published', label: 'Published', todo: 'Publish the event so guests can reply' },
  { key: 'replies', label: 'Replies', todo: 'Share the invitation link and collect replies' },
  { key: 'held', label: 'Held', todo: 'After the day, mark the event completed' },
]

// Where each step's work is done, for the "Next" button. A path, or '#id' of a section on the
// event page.
export function journeyTarget(key, eventId) {
  switch (key) {
    case 'invitation': return `/events/${eventId}/invitation`
    case 'menu': return '#menu-budget-heading'
    case 'replies': return '#invitation-heading'
    case 'published':
    case 'held': return '#event-actions'
    default: return `/events/${eventId}`
  }
}

// -> { steps: [{ key, label, todo, done }], done: 3, total: 6, next: step | null, cancelled }
export function eventJourney(event) {
  const status = event.status
  const live = status === 'published' || status === 'completed'
  const rsvp = event.rsvpSummary || {}
  const doneByKey = {
    created: true,
    invitation: Boolean(event.invitation),
    menu: Array.isArray(event.menu) && event.menu.length > 0,
    published: live,
    replies: (rsvp.replies || 0) > 0,
    held: status === 'completed',
  }
  const steps = JOURNEY_STEPS.map((step) => ({ ...step, done: doneByKey[step.key] }))
  const done = steps.filter((step) => step.done).length
  const cancelled = status === 'cancelled'
  return {
    steps,
    done,
    total: steps.length,
    next: cancelled ? null : steps.find((step) => !step.done) || null,
    cancelled,
  }
}
