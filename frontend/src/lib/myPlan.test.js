// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { planEndText, scheduledText, usageLines, usagePercent } from './myPlan.js'

test('usage bars are a percentage of the limit, capped at 100', () => {
  assert.equal(usagePercent(4, 30), 13)
  assert.equal(usagePercent(0, 10), 0)
  assert.equal(usagePercent(12, 10), 100)
  assert.equal(usagePercent(1, 0), 100)
})

test('usage lines read "4 of 30" and say when a limit is reached', () => {
  const lines = usageLines({ aiRequests: { used: 4, limit: 30, resetsOn: '2027-01-01' }, activeEvents: { used: 3, limit: 3 } })
  assert.deepEqual(lines.map((l) => [l.key, l.text, l.full]), [['aiRequests', '4 of 30', false], ['activeEvents', '3 of 3', true]])
  assert.deepEqual(usageLines(null), [])
})

test('the end date and a scheduled plan are shown in Dhaka time', () => {
  assert.equal(planEndText({ status: 'free', endsOn: null }), 'Free, no end date')
  assert.equal(planEndText({ status: 'active', endsOn: '2027-01-16T20:00:00Z' }), 'Ends on 17 January 2027')
  assert.equal(scheduledText({ scheduled: null }), null)
  assert.equal(scheduledText({ scheduled: { plan: { name: 'Plus' }, startsAt: '2027-01-16T20:00:00Z' } }), 'Plus starts on 17 January 2027')
})
