// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { quantitiesText } from './reports.js'
import { fileNameFrom } from './api.js'
import { needsUpgrade } from './plans.js'

test('quantitiesText: per unit, never added across units', () => {
  assert.equal(quantitiesText([{ unit: 'kg', quantity: 15 }, { unit: 'plate', quantity: 30 }]), '15 kg · 30 plate')
  assert.equal(quantitiesText([{ unit: 'meal_box', quantity: 2 }]), '2 meal box')
  assert.equal(quantitiesText([]), 'None')
  assert.equal(quantitiesText(undefined), 'None')
})

test('fileNameFrom: the name the server gives the download', () => {
  assert.equal(fileNameFrom('attachment; filename="event-report-wedding.csv"'), 'event-report-wedding.csv')
  assert.equal(fileNameFrom(null, 'report.csv'), 'report.csv')
})

test('needsUpgrade: a reached limit or a benefit the plan lacks', () => {
  assert.equal(needsUpgrade({ code: 'PLAN_UPGRADE_REQUIRED' }), true)
  assert.equal(needsUpgrade({ code: 'PLAN_LIMIT_REACHED' }), true)
  assert.equal(needsUpgrade({ code: 'EVENT_NOT_FOUND' }), false)
  assert.equal(needsUpgrade(null), false)
})
