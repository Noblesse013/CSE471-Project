import { formatDhaka, formatTaka } from './events.js'

export const RSVP_NEAR_MS = 3 * 24 * 60 * 60 * 1000

const asNumber = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null)

const toTime = (value) => {
  if (!value) return null
  const time = new Date(value).getTime()
  return Number.isFinite(time) ? time : null
}

export function eventKpis(event, { spent = null, foodPlan = null } = {}) {
  const rsvp = (event && event.rsvpSummary) || {}
  const expected = Number(rsvp.expectedGuests ?? (event && event.guestCount)) || 0
  const attending = Number(rsvp.attending) || 0
  const maybe = Number(rsvp.maybe) || 0
  const declined = Number(rsvp.declined) || 0
  const awaitingReply = Number(rsvp.awaitingReply) || 0
  const answered = attending + maybe + declined
  const rsvpPercent = expected > 0 ? Math.min(100, Math.round((answered / expected) * 100)) : 0

  const budget = Number(event && event.budget) || 0
  const spentValue = asNumber(spent)
  const budgetPercent = spentValue !== null && budget > 0 ? Math.round((spentValue / budget) * 100) : null
  const overBudget = spentValue !== null && budget > 0 && spentValue > budget

  const hasMenu = Boolean(event && Array.isArray(event.menu) && event.menu.length > 0)
  const food = hasMenu && foodPlan
    ? {
        known: true,
        plannedCost: Number(foodPlan.totalPlannedCost) || 0,
        neededCost: Number(foodPlan.totalEstimatedCost) || 0,
        plannedFor: foodPlan.lastPlannedFor ?? null,
        headcount: Number(foodPlan.headcount) || 0,
        needsUpdate: Boolean(foodPlan.needsUpdate),
      }
    : { known: false }

  return {
    rsvp: { answered, expected, percent: rsvpPercent },
    confirmed: { attending, maybe, awaitingReply, expected },
    budget: { known: spentValue !== null, spent: spentValue, budget, percent: budgetPercent, over: overBudget },
    food,
  }
}

function deadlineDetail(msLeft, deadline) {
  const minutes = Math.max(1, Math.ceil(msLeft / 60000))
  let away
  if (minutes < 60) away = `in ${minutes} min`
  else if (minutes < 24 * 60) {
    const hours = Math.ceil(minutes / 60)
    away = `in ${hours} hour${hours === 1 ? '' : 's'}`
  } else {
    const days = Math.ceil(minutes / (24 * 60))
    away = `in ${days} day${days === 1 ? '' : 's'}`
  }
  const when = formatDhaka(deadline, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit', hour12: true })
  return `Replies close ${when} (${away}).`
}

export function eventAlerts(event, { spent = null, now = Date.now() } = {}) {
  const alerts = []
  if (!event || event.status === 'cancelled') return alerts

  const deadline = toTime(event.invitation && event.invitation.rsvpDeadline)
  const msLeft = deadline === null ? null : deadline - now
  if (event.status !== 'completed' && msLeft !== null && msLeft > 0 && msLeft <= RSVP_NEAR_MS) {
    alerts.push({ key: 'rsvp-deadline', tone: 'amber', title: 'RSVP deadline near', detail: deadlineDetail(msLeft, deadline) })
  }

  const budget = Number(event.budget) || 0
  const spentValue = asNumber(spent)
  if (spentValue !== null && budget > 0 && spentValue > budget) {
    const over = Math.round((spentValue - budget) * 100) / 100
    alerts.push({
      key: 'over-budget',
      tone: 'red',
      title: 'Spending over planned budget',
      detail: `Recorded expenses are ${formatTaka(spentValue)} against a ${formatTaka(budget)} budget (${formatTaka(over)} over).`,
    })
  }
  return alerts
}

export function hostAlerts(events = [], { spentByEvent = {}, now = Date.now() } = {}) {
  const alerts = []
  for (const event of events) {
    if (!event || event.status === 'cancelled' || event.status === 'completed' || event.when === 'past') continue
    const spent = spentByEvent && spentByEvent[event._id] !== undefined ? spentByEvent[event._id] : null
    for (const alert of eventAlerts(event, { spent, now })) {
      alerts.push({ ...alert, key: `${event._id}-${alert.key}`, eventId: event._id, eventTitle: event.title })
    }
  }
  const order = { red: 0, amber: 1 }
  return alerts.sort((a, b) => (order[a.tone] ?? 2) - (order[b.tone] ?? 2))
}
