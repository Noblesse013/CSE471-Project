// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  cheapestOpenId, checkQuoteForm, checkRequestForm, historyText, hostActions, parseInclusions, priceText, sortByPrice, vendorActions,
} from './quotations.js'

const TODAY = '2026-12-18'

test('buttons follow the status', () => {
  assert.deepEqual(hostActions({ status: 'quoted' }), ['approve', 'revise', 'reject', 'withdraw'])
  assert.deepEqual(hostActions({ status: 'requested' }), ['withdraw'])
  assert.deepEqual(hostActions({ status: 'approved' }), [], 'approved is locked')
  assert.deepEqual(vendorActions({ status: 'revision_requested' }), ['quote', 'reject'])
  assert.deepEqual(vendorActions({ status: 'quoted' }), [])
})

test('comparison is cheapest first, unquoted last, and highlights the cheapest open quote', () => {
  const rows = [
    { id: 'a', status: 'requested', latest: null, createdAt: '2026-12-01' },
    { id: 'b', status: 'quoted', latest: { price: 90000 }, createdAt: '2026-12-02' },
    { id: 'c', status: 'rejected', latest: { price: 50000 }, createdAt: '2026-12-03' },
    { id: 'd', status: 'quoted', latest: { price: 70000 }, createdAt: '2026-12-04' },
  ]
  assert.deepEqual(sortByPrice(rows).map((r) => r.id), ['c', 'd', 'b', 'a'])
  assert.equal(cheapestOpenId(rows), 'd', 'a rejected quote is not highlighted')
  assert.equal(priceText(rows[0]), '—')
  assert.equal(priceText(rows[1]), '৳90,000')
})

test('inclusions are split on commas and lines, without blanks or repeats', () => {
  assert.deepEqual(parseInclusions('Hall, Decor\nLights,, hall'), ['Hall', 'Decor', 'Lights'])
  assert.deepEqual(parseInclusions(''), [])
})

test('the request form needs an event, a future date, a shift and whole guests', () => {
  const ok = checkRequestForm({ eventId: 'e1', providerId: 'p1', date: '2026-12-20', shift: 'evening', guestCount: '200', notes: ' Parking ' }, { today: TODAY })
  assert.deepEqual(ok.body, { eventId: 'e1', providerId: 'p1', date: '2026-12-20', shift: 'evening', guestCount: 200, notes: 'Parking' })
  const bad = checkRequestForm({ eventId: '', date: '2026-12-01', shift: '', guestCount: '2.5' }, { today: TODAY })
  assert.equal(bad.body, null)
  assert.deepEqual(Object.keys(bad.errors).sort(), ['date', 'eventId', 'guestCount', 'shift'])
})

test('the quote form needs whole taka and a validity from today to the event day', () => {
  const ok = checkQuoteForm({ price: '80000', inclusions: 'Hall, Decor', validUntil: '2026-12-19', note: '' }, { today: TODAY, eventDay: '2026-12-20' })
  assert.deepEqual(ok.body, { price: 80000, inclusions: ['Hall', 'Decor'], validUntil: '2026-12-19' })
  for (const price of ['', '100.5', '-1', 'abc', '99999999']) {
    assert.ok(checkQuoteForm({ price, validUntil: '2026-12-19' }, { today: TODAY }).errors.price, price)
  }
  assert.ok(checkQuoteForm({ price: '1', validUntil: '2026-12-17' }, { today: TODAY }).errors.validUntil)
  assert.ok(checkQuoteForm({ price: '1', validUntil: '2026-12-21' }, { today: TODAY, eventDay: '2026-12-20' }).errors.validUntil)
})

test('history lines say what happened, who did it and which version', () => {
  assert.equal(historyText({ action: 'revision_requested', actorRole: 'host', actor: { name: 'Rafi' }, version: 1 }), 'Revision requested by Rafi (version 1)')
  assert.equal(historyText({ action: 'expired', actorRole: 'system', version: null }), 'Expired automatically')
})
