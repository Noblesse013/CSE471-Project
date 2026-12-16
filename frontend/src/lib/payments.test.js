// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { paymentOutcome } from './payments.js'

test('only the server saying "paid" shows the payment as received', () => {
  assert.equal(paymentOutcome('success', { status: 'paid' }).title, 'Payment received')
  // Landing on the success page isn't enough: still confirming.
  const waiting = paymentOutcome('success', { status: 'initiated' })
  assert.equal(waiting.waiting, true)
  assert.match(waiting.title, /Confirming/)
  // The server's answer wins over the page's name.
  assert.equal(paymentOutcome('success', { status: 'failed', failureReason: 'Amount mismatch.' }).title, 'Payment failed')
  assert.equal(paymentOutcome('failed', { status: 'paid' }).title, 'Payment received')
})

test('failed, cancelled and unknown payments', () => {
  assert.match(paymentOutcome('failed', { status: 'failed', failureReason: 'Declined.' }).text, /Declined\./)
  assert.equal(paymentOutcome('cancelled', { status: 'cancelled' }).title, 'Payment cancelled')
  assert.equal(paymentOutcome('cancelled', null).title, 'Payment cancelled')
  assert.equal(paymentOutcome('failed', null).title, 'Payment failed')
  assert.equal(paymentOutcome('success', null).title, 'Payment not found')
  assert.equal(paymentOutcome('failed', { status: 'initiated' }).waiting, false)
})
