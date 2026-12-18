// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { confirmText, planAction, planEndText, scheduledText, usageLines, usagePercent } from './myPlan.js'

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

const STARTER = { key: 'starter', name: 'Starter', priceUsd: 0 }
const PLUS = { key: 'plus', name: 'Plus', priceUsd: 15 }
const PRO = { key: 'pro', name: 'Pro', priceUsd: 25 }

test('the plans page offers buy, extend, upgrade or downgrade the way the server applies them', () => {
  const free = { status: 'free', plan: STARTER, canBuyPlans: true, scheduled: null }
  assert.equal(planAction(STARTER, free).kind, 'current')
  assert.deepEqual(planAction(PLUS, free), { kind: 'buy', label: 'Buy Plus', note: null })
  const onPlus = { status: 'active', plan: PLUS, canBuyPlans: true, scheduled: null }
  assert.equal(planAction(PLUS, onPlus).kind, 'extend')
  assert.equal(planAction(PRO, onPlus).kind, 'upgrade')
  assert.equal(planAction(STARTER, onPlus).kind, 'none', 'Starter has no checkout')
  const onPro = { status: 'active', plan: PRO, canBuyPlans: true, scheduled: { plan: PLUS, startsAt: '2027-01-17T00:00:00Z' } }
  assert.equal(planAction(PLUS, onPro).kind, 'scheduled')
  assert.match(confirmText(PRO, planAction(PRO, onPlus)), /no refund/)
})

test('only hosts get buttons', () => {
  assert.equal(planAction(PLUS, { status: 'free', plan: STARTER, canBuyPlans: false }).kind, 'none')
  assert.equal(planAction(PLUS, null).kind, 'none', 'logged out')
})
