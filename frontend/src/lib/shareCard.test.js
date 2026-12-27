import { test } from 'node:test'
import assert from 'node:assert/strict'
import { shareCardFileName, shareCardLines } from './shareCard.js'

const amount = (value, unit) => `${value} ${unit}`

test('the picture leads with the food shared, then the other amounts and the facts', () => {
  const lines = shareCardLines({
    summary: { deliveries: 6, organizations: 2, peopleServed: 55 },
    totals: [{ unit: 'kg', delivered: 57 }, { unit: 'packets', delivered: 60 }, { unit: 'plates', delivered: 0 }],
  }, amount)
  assert.equal(lines.big, '57 kg')
  assert.equal(lines.under, 'of my surplus food found a home')
  assert.equal(lines.more, 'and 60 packets')
  assert.deepEqual(lines.facts, [
    { value: 6, label: 'deliveries' },
    { value: 2, label: 'homes and groups reached' },
    { value: 55, label: 'people fed on the street' },
  ])
})

test('one of each reads in the singular, and zeros are left out', () => {
  const lines = shareCardLines({ summary: { deliveries: 1, organizations: 1, peopleServed: 0 }, totals: [{ unit: 'kg', delivered: 4 }] }, amount)
  assert.deepEqual(lines.facts, [{ value: 1, label: 'delivery' }, { value: 1, label: 'home or group reached' }])
  assert.equal(lines.more, '')
})

test('no picture before the first delivery', () => {
  assert.equal(shareCardLines({ summary: { deliveries: 0 }, totals: [] }, amount), null)
  assert.equal(shareCardLines(null, amount), null)
})

test('the file is named for the month', () => {
  assert.equal(shareCardFileName(new Date(2026, 11, 25)), 'utshob-impact-2026-12.png')
})
