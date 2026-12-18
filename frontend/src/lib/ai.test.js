// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPlanLimit, latestBatch, latestPending } from './ai.js'

test('latestBatch: the newest comparison of one kind, in the order AI gave it', () => {
  // As GET /api/ai/suggestions sends them: newest first.
  const list = [
    { _id: 'w1', kind: 'wording', batch: null },
    { _id: 'b5', kind: 'budget', batch: 'B2' },
    { _id: 'b4', kind: 'budget', batch: 'B2' },
    { _id: 'b3', kind: 'budget', batch: 'B1' },
    { _id: 'b2', kind: 'budget', batch: 'B1' },
  ]
  assert.deepEqual(latestBatch(list, 'budget').map((s) => s._id), ['b4', 'b5'])
  assert.deepEqual(latestBatch(list, 'template'), [])
  assert.deepEqual(latestBatch([], 'budget'), [])
})

test('latestPending: the newest open suggestion of one kind', () => {
  const list = [
    { _id: 'f3', kind: 'food_plan', status: 'discarded' },
    { _id: 'b1', kind: 'budget', status: 'pending' },
    { _id: 'f2', kind: 'food_plan', status: 'pending' },
    { _id: 'f1', kind: 'food_plan', status: 'pending' },
  ]
  assert.equal(latestPending(list, 'food_plan')._id, 'f2')
  assert.equal(latestPending(list, 'wording'), null)
})

test('isPlanLimit: only the plan limit error', () => {
  assert.equal(isPlanLimit({ code: 'PLAN_LIMIT_REACHED' }), true)
  assert.equal(isPlanLimit({ code: 'AI_BAD_ANSWER' }), false)
  assert.equal(isPlanLimit(null), false)
})
