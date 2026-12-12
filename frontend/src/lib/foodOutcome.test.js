import assert from 'node:assert/strict'
import { test } from 'node:test'
import { outcomeHeadline, outcomeRows } from './foodOutcome.js'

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
})
