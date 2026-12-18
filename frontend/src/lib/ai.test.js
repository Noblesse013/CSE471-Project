// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isPlanLimit, latestBatch } from './ai.js'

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

test('isPlanLimit: only the plan limit error', () => {
  assert.equal(isPlanLimit({ code: 'PLAN_LIMIT_REACHED' }), true)
  assert.equal(isPlanLimit({ code: 'AI_BAD_ANSWER' }), false)
  assert.equal(isPlanLimit(null), false)
})
