// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { bookingActions, bookingHistoryText, canPayDeposit, depositText, reasonError } from './bookings.js'

const TODAY = '2026-12-18'

test('buttons follow the status, the role and the day', () => {
  assert.deepEqual(bookingActions({ status: 'pending', date: '2026-12-20' }, 'vendor', TODAY), ['confirm', 'decline', 'cancel'])
  assert.deepEqual(bookingActions({ status: 'pending', date: '2026-12-20' }, 'host', TODAY), ['cancel'])
  assert.deepEqual(bookingActions({ status: 'confirmed', date: '2026-12-20' }, 'host', TODAY), ['cancel'], 'not completed before the day')
  assert.deepEqual(bookingActions({ status: 'confirmed', date: '2026-12-17' }, 'vendor', TODAY), ['cancel', 'complete'])
  assert.deepEqual(bookingActions({ status: 'cancelled', date: '2026-12-17' }, 'host', TODAY), [])
  assert.deepEqual(bookingActions({ status: 'completed', date: '2026-12-17' }, 'vendor', TODAY), [])
})

test('history lines say what happened and who did it', () => {
  assert.equal(bookingHistoryText({ action: 'cancelled', actorRole: 'host', actor: { name: 'Rafi' } }), 'Cancelled by Rafi (host)')
  assert.equal(bookingHistoryText({ action: 'declined', actorRole: 'vendor', actor: null }), 'Declined by the vendor (vendor)')
})

test('a cancellation needs a short reason', () => {
  assert.equal(reasonError('  '), 'Please give a reason.')
  assert.ok(reasonError('x'.repeat(1001)))
  assert.equal(reasonError('Date moved'), null)
})

test('the deposit can be paid once, by the host, on an active booking', () => {
  const due = { status: 'confirmed', deposit: null, depositDue: 17000 }
  assert.equal(canPayDeposit(due, 'host'), true)
  assert.equal(canPayDeposit(due, 'vendor'), false)
  assert.equal(canPayDeposit({ ...due, status: 'cancelled' }, 'host'), false)
  const paid = { ...due, deposit: { amountBdt: 17000, balanceDue: 68000 }, depositDue: 0 }
  assert.equal(canPayDeposit(paid, 'host'), false)
  assert.equal(depositText(paid), 'Paid ৳17,000 · ৳68,000 due later')
  assert.equal(depositText(due), '৳17,000 to pay')
})
