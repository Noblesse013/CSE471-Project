import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { eventAlerts, eventKpis, hostAlerts, RSVP_NEAR_MS } from './eventInsights.js'
import { formatTaka } from './events.js'

const NOW = Date.parse('2026-12-16T12:00:00Z')

const rsvpSummary = (overrides = {}) => ({
  expectedGuests: 100, replies: 4, attending: 30, maybe: 10, declined: 10, awaitingReply: 50, ...overrides,
})

const event = (overrides = {}) => ({
  _id: 'e1',
  title: 'Rafi & Nabila Wedding',
  status: 'published',
  when: 'upcoming',
  eventDate: '2026-12-30T13:00:00Z',
  guestCount: 100,
  budget: 100000,
  menu: [{ name: 'Biryani', plannedQuantity: 60, unitPrice: 300 }],
  invitation: { rsvpDeadline: new Date(NOW + 2 * 24 * 60 * 60 * 1000).toISOString() },
  rsvpSummary: rsvpSummary(),
  ...overrides,
})

const foodPlan = (overrides = {}) => ({
  headcount: 90,
  lastPlannedFor: 100,
  totalPlannedCost: 18000,
  totalEstimatedCost: 16200,
  needsUpdate: true,
  ...overrides,
})

describe('eventKpis', () => {
  test('works out RSVP rate, confirmed guests, budget use and food planned vs needed', () => {
    const kpis = eventKpis(event(), { spent: 125000, foodPlan: foodPlan() })
    assert.deepEqual(kpis.rsvp, { answered: 50, expected: 100, percent: 50 })
    assert.deepEqual(kpis.confirmed, { attending: 30, maybe: 10, awaitingReply: 50, expected: 100 })
    assert.deepEqual(kpis.budget, { known: true, spent: 125000, budget: 100000, percent: 125, over: true })
    assert.deepEqual(kpis.food, {
      known: true, plannedCost: 18000, neededCost: 16200, plannedFor: 100, headcount: 90, needsUpdate: true,
    })
  })

  test('clamps the RSVP rate at 100% and copes with a zero budget or expected guests', () => {
    const kpis = eventKpis(
      event({ guestCount: 10, budget: 0, rsvpSummary: rsvpSummary({ expectedGuests: 10, attending: 20, maybe: 10, declined: 5 }) }),
      { spent: 500 },
    )
    assert.equal(kpis.rsvp.percent, 100)
    assert.equal(kpis.budget.percent, null)
    assert.equal(kpis.budget.over, false)
    assert.equal(kpis.budget.known, true)

    const noGuests = eventKpis(event({ guestCount: 0, rsvpSummary: rsvpSummary({ expectedGuests: 0 }) }))
    assert.equal(noGuests.rsvp.percent, 0)
  })

  test('reports missing spending and food data as unknown', () => {
    const kpis = eventKpis(event({ menu: [], budget: 50000 }), { spent: null, foodPlan: null })
    assert.equal(kpis.budget.known, false)
    assert.equal(kpis.budget.percent, null)
    assert.equal(kpis.food.known, false)

    const noPlan = eventKpis(event(), { spent: 0, foodPlan: null })
    assert.equal(noPlan.budget.known, true)
    assert.equal(noPlan.budget.percent, 0)
    assert.equal(noPlan.budget.over, false)
    assert.equal(noPlan.food.known, false)
  })
})

describe('eventAlerts', () => {
  test('warns when the RSVP deadline is within 3 days and still open', () => {
    const near = eventAlerts(event(), { now: NOW })
    assert.equal(near.length, 1)
    assert.equal(near[0].key, 'rsvp-deadline')
    assert.equal(near[0].tone, 'amber')
    assert.match(near[0].detail, /Replies close .*\(in 2 days\)\./)

    const exactlyNear = eventAlerts(event({ invitation: { rsvpDeadline: new Date(NOW + RSVP_NEAR_MS).toISOString() } }), { now: NOW })
    assert.equal(exactlyNear.length, 1)
  })

  test('does not warn for a deadline far away, already passed, or on a completed event', () => {
    const far = event({ invitation: { rsvpDeadline: new Date(NOW + RSVP_NEAR_MS + 1).toISOString() } })
    assert.deepEqual(eventAlerts(far, { now: NOW }), [])

    const passed = event({ invitation: { rsvpDeadline: new Date(NOW - 1000).toISOString() } })
    assert.deepEqual(eventAlerts(passed, { now: NOW }), [])

    const completed = event({
      status: 'completed',
      invitation: { rsvpDeadline: new Date(NOW + 60 * 60 * 1000).toISOString() },
    })
    assert.deepEqual(eventAlerts(completed, { now: NOW }), [])
  })

  test('formats short deadlines in hours and minutes', () => {
    const minutes = eventAlerts(event({ invitation: { rsvpDeadline: new Date(NOW + 20 * 60 * 1000).toISOString() } }), { now: NOW })
    assert.match(minutes[0].detail, /\(in 20 min\)/)
    const hours = eventAlerts(event({ invitation: { rsvpDeadline: new Date(NOW + 5 * 60 * 60 * 1000).toISOString() } }), { now: NOW })
    assert.match(hours[0].detail, /\(in 5 hours\)/)
  })

  test('warns when recorded spending is over the planned budget', () => {
    const deadlineFar = { rsvpDeadline: new Date(NOW + 30 * 24 * 60 * 60 * 1000).toISOString() }
    const over = eventAlerts(event({ budget: 50000, invitation: deadlineFar }), { spent: 62000, now: NOW })
    assert.equal(over.length, 1)
    assert.equal(over[0].key, 'over-budget')
    assert.equal(over[0].tone, 'red')
    assert.ok(over[0].detail.includes(formatTaka(62000)))
    assert.ok(over[0].detail.includes(formatTaka(50000)))
    assert.ok(over[0].detail.includes(formatTaka(12000)))

    const exact = eventAlerts(event({ budget: 50000, invitation: deadlineFar }), { spent: 50000, now: NOW })
    assert.deepEqual(exact, [])
    const zeroBudget = eventAlerts(event({ budget: 0, invitation: deadlineFar }), { spent: 5000, now: NOW })
    assert.deepEqual(zeroBudget, [])
  })

  test('returns nothing for a cancelled event', () => {
    assert.deepEqual(eventAlerts(event({ status: 'cancelled' }), { spent: 999999, now: NOW }), [])
  })
})

describe('hostAlerts', () => {
  test('collects alerts for upcoming events, skips past/completed/cancelled ones, and puts red first', () => {
    const deadlineFar = { rsvpDeadline: new Date(NOW + 30 * 24 * 60 * 60 * 1000).toISOString() }
    const events = [
      event({ _id: 'a', title: 'Deadline soon' }),
      event({ _id: 'b', title: 'Over budget', invitation: deadlineFar }),
      event({ _id: 'past', title: 'Past event', when: 'past' }),
      event({ _id: 'done', title: 'Done', status: 'completed' }),
      event({ _id: 'cancelled', title: 'Cancelled', status: 'cancelled' }),
    ]
    const alerts = hostAlerts(events, { spentByEvent: { b: 150000 }, now: NOW })
    assert.deepEqual(alerts.map((a) => [a.eventId, a.key, a.tone]), [
      ['b', 'b-over-budget', 'red'],
      ['a', 'a-rsvp-deadline', 'amber'],
    ])
    assert.equal(alerts[0].eventTitle, 'Over budget')
    assert.equal(alerts[1].title, 'RSVP deadline near')
  })

  test('ignores missing spending data and still alerts on deadlines', () => {
    const alerts = hostAlerts([event()], { now: NOW })
    assert.equal(alerts.length, 1)
    assert.equal(alerts[0].key, 'e1-rsvp-deadline')
  })
})
