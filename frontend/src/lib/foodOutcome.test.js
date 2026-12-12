import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  arrivalAmounts, arrivalBody, arrivalProblem, arrivalSummary, confirmationDetails, outcomeHeadline, outcomeRows,
} from './foodOutcome.js'

const ZERO = { shortage: 0, accepted: 0, distributed: 0, rejectedUnsafe: 0, disputed: 0, disposed: 0, redirected: 0 }
const delivered = (overrides = {}) => ({
  recorded: true,
  status: 'awaiting',
  category: 'orphanage',
  unit: 'kg',
  delivered: 20,
  remaining: 20,
  parts: { ...ZERO },
  coordinator: { name: 'Hope Orphanage' },
  ...overrides,
})
const kg = (n) => `${n} kg`

test('rows: delivered, only the parts with something in them, then what is still to record', () => {
  assert.deepEqual(outcomeRows(null), [])
  assert.deepEqual(outcomeRows({ recorded: false }), [])
  assert.deepEqual(outcomeRows(delivered()).map((row) => [row.label, row.quantity]), [
    ['Delivered', 20],
    ['Still to record', 20],
  ])
  const partly = delivered({ status: 'in_progress', remaining: 2, parts: { ...ZERO, accepted: 15, disputed: 3 } })
  assert.deepEqual(outcomeRows(partly).map((row) => [row.label, row.quantity]), [
    ['Delivered', 20],
    ['Accepted', 15],
    ['Disputed', 3],
    ['Still to record', 2],
  ])
})

test('headline: worded for an orphanage or a street team, and by how much is recorded', () => {
  assert.equal(outcomeHeadline(null), null)
  assert.equal(outcomeHeadline({ recorded: false }), null)

  const orphanage = outcomeHeadline(delivered(), kg)
  assert.equal(orphanage.title, 'Not confirmed yet')
  assert.match(orphanage.text, /^Hope Orphanage hasn't recorded how much arrived and was accepted/)

  const street = outcomeHeadline(delivered({ category: 'street', coordinator: { name: 'Street Meals' } }), kg)
  assert.equal(street.title, 'No distribution recorded yet')
  assert.match(street.text, /^Street Meals hasn't recorded how much was handed out/)

  assert.equal(outcomeHeadline(delivered({ category: 'unclassified', coordinator: null }), kg).title, 'Not recorded yet')
  assert.equal(outcomeHeadline(delivered({ status: 'in_progress', remaining: 2 }), kg).text, '2 kg still to record.')
  const done = outcomeHeadline(delivered({ status: 'complete', remaining: 0 }), kg)
  assert.deepEqual([done.tone, done.title, done.text], ['green', 'All recorded', 'Every part of the 20 kg is accounted for.'])

  // The orphanage that may confirm is asked to, in its own words.
  const own = outcomeHeadline(delivered({ actions: { confirm: true } }), kg)
  assert.equal(own.text, 'Record how much arrived and how much you accepted.')
})

const form = (overrides = {}) => ({
  received: '20', accepted: '20', rejectedUnsafe: '', safetyReason: '', disputed: '', disputeReason: '', disputeDetails: '', note: '',
  ...overrides,
})
const check = (overrides, options = {}) => arrivalProblem(form(overrides), { delivered: 20, decimals: true, amount: kg, ...options })

test('arrival amounts: what didn\'t arrive is the shortage, and what isn\'t decided stays', () => {
  const partly = arrivalAmounts(form({ received: '18', accepted: '12', disputed: '3' }), 20)
  assert.deepEqual(
    [partly.received, partly.accepted, partly.rejectedUnsafe, partly.disputed, partly.shortage, partly.undecided],
    [18, 12, 0, 3, 2, 3],
  )
  assert.equal(arrivalAmounts(form({ received: '0.3', accepted: '0.1', rejectedUnsafe: '0.2' }), 0.3).undecided, 0)
  // Amounts that don't add up leave nothing to show yet.
  assert.equal(arrivalAmounts(form({ received: '10', accepted: '11' }), 20).undecided, null)
  assert.equal(arrivalAmounts(form({ received: '' }), 20).shortage, null)
  assert.equal(arrivalSummary(partly, kg), 'Accepted 12 kg, 3 kg disputed, 3 kg not decided yet, 2 kg didn\'t arrive.')
  assert.equal(arrivalSummary(arrivalAmounts(form(), 20), kg), 'Accepted 20 kg.')
  assert.equal(arrivalSummary(arrivalAmounts(form({ accepted: '30' }), 20), kg), '')
})

test('arrival problems are explained like the backend does', () => {
  assert.equal(check({}), '')
  assert.equal(check({ received: '' }), 'Enter how much arrived.')
  assert.equal(check({ received: '-1' }), 'How much arrived must be a number of 0 or more.')
  assert.equal(check({ accepted: 'abc' }), 'Accepted must be a number of 0 or more.')
  assert.equal(check({ received: '21' }), 'How much arrived can\'t be more than the 20 kg delivered.')
  assert.equal(
    check({ received: '10', accepted: '8', disputed: '3', disputeReason: 'other', disputeDetails: 'Two boxes missing' }),
    'Accepted, rejected and disputed add up to 11 kg, which is more than the 10 kg that arrived.',
  )
  assert.equal(check({ received: '11.5', accepted: '' }, { delivered: 12, decimals: false }), 'How much arrived must be a whole number.')
  assert.equal(check({ accepted: '18', rejectedUnsafe: '2' }), 'Say why the food was rejected as unsafe.')
  assert.equal(check({ accepted: '18', disputed: '2', disputeDetails: 'Cold' }), 'Choose a reason for the dispute.')
  assert.equal(check({ accepted: '18', disputed: '2', disputeReason: 'quality_issue' }), 'Describe what is disputed.')
})

test('the confirm body sends numbers, and a reason only with its amount', () => {
  assert.deepEqual(
    arrivalBody(form({ accepted: '15', disputed: '3', disputeReason: 'quality_issue', disputeDetails: ' Cold rice ', safetyReason: 'Left over', note: ' ' })),
    { received: 20, accepted: 15, rejectedUnsafe: 0, disputed: 3, disputeReason: 'quality_issue', disputeDetails: 'Cold rice' },
  )
  assert.deepEqual(
    arrivalBody(form({ accepted: '17', rejectedUnsafe: '3', safetyReason: ' Smelled sour ', note: ' Served at lunch ' })),
    { received: 20, accepted: 17, rejectedUnsafe: 3, disputed: 0, safetyReason: 'Smelled sour', note: 'Served at lunch' },
  )
})

test('confirmation details: what arrived, then the reasons and note that were given', () => {
  assert.deepEqual(confirmationDetails(delivered(), kg), [])
  const confirmed = delivered({
    confirmation: { received: 18, safetyReason: 'Smelled sour', disputeReason: 'quality_issue', disputeDetails: 'Cold rice', note: null },
  })
  assert.deepEqual(confirmationDetails(confirmed, kg).map((row) => [row.label, row.text]), [
    ['Arrived', '18 kg'],
    ['Why it was unsafe', 'Smelled sour'],
    ['Dispute', 'Quality problem: Cold rice'],
  ])
})
