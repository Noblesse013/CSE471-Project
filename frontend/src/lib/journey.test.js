import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eventJourney, journeyTarget } from './journey.js'

const draft = { status: 'draft', invitation: null, menu: [], rsvpSummary: { replies: 0 } }

test('a new draft has only the first step done, and the invitation is next', () => {
  const journey = eventJourney(draft)
  assert.equal(journey.done, 1)
  assert.equal(journey.total, 6)
  assert.equal(journey.next.key, 'invitation')
  assert.equal(journey.cancelled, false)
})

test('steps can be done out of order; next is the first one still open', () => {
  const journey = eventJourney({ ...draft, menu: [{ name: 'Biryani' }] })
  assert.equal(journey.done, 2)
  assert.equal(journey.next.key, 'invitation')
})

test('a published event with replies waits to be held', () => {
  const journey = eventJourney({ status: 'published', invitation: {}, menu: [{}], rsvpSummary: { replies: 4 } })
  assert.equal(journey.done, 5)
  assert.equal(journey.next.key, 'held')
})

test('a completed event has every step done and nothing next', () => {
  const journey = eventJourney({ status: 'completed', invitation: {}, menu: [{}], rsvpSummary: { replies: 1 } })
  assert.equal(journey.done, 6)
  assert.equal(journey.next, null)
})

test('a cancelled event has nothing next', () => {
  const journey = eventJourney({ ...draft, status: 'cancelled' })
  assert.equal(journey.cancelled, true)
  assert.equal(journey.next, null)
})

test('missing fields count as not done', () => {
  assert.equal(eventJourney({ status: 'draft' }).done, 1)
})

test('each step points at where its work is done', () => {
  assert.equal(journeyTarget('invitation', 'e1'), '/events/e1/invitation')
  assert.equal(journeyTarget('menu', 'e1'), '#menu-budget-heading')
  assert.equal(journeyTarget('published', 'e1'), '#event-actions')
})
