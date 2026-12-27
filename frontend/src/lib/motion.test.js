import { test } from 'node:test'
import assert from 'node:assert/strict'
import { countdownParts, easeOutCubic, formatLike, splitNumber } from './motion.js'

test('splitNumber finds the number inside taka amounts, percents and counts', () => {
  assert.deepEqual(splitNumber('৳4,68,000'), { prefix: '৳', number: 468000, decimals: 0, grouping: 'en-IN', suffix: '' })
  assert.deepEqual(splitNumber('12%'), { prefix: '', number: 12, decimals: 0, grouping: 'plain', suffix: '%' })
  assert.deepEqual(splitNumber('9 of 10'), { prefix: '', number: 9, decimals: 0, grouping: 'plain', suffix: ' of 10' })
  assert.deepEqual(splitNumber('58.5%'), { prefix: '', number: 58.5, decimals: 1, grouping: 'plain', suffix: '%' })
  assert.equal(splitNumber('120,000').grouping, 'en-US')
  assert.equal(splitNumber(14).number, 14)
})

test('splitNumber leaves values without a number alone', () => {
  assert.equal(splitNumber('Free'), null)
  assert.equal(splitNumber('–'), null)
  assert.equal(splitNumber(null), null)
  assert.equal(splitNumber(Number.NaN), null)
})

test('formatLike writes a value back in the original style', () => {
  assert.equal(formatLike(splitNumber('৳8,00,000'), 468000), '৳4,68,000')
  assert.equal(formatLike(splitNumber('৳8,00,000'), 1234.6), '৳1,235')
  assert.equal(formatLike(splitNumber('58.5%'), 12), '12.0%')
  assert.equal(formatLike(splitNumber('1500 guests'), 750), '750 guests')
})

test('easeOutCubic runs from 0 to 1', () => {
  assert.equal(easeOutCubic(0), 0)
  assert.equal(easeOutCubic(1), 1)
  assert.ok(easeOutCubic(0.5) > 0.5)
})

test('countdownParts splits the time left and stops at zero', () => {
  const now = Date.parse('2026-12-25T00:00:00Z')
  assert.deepEqual(countdownParts('2026-12-26T03:04:05Z', now), { past: false, days: 1, hours: 3, minutes: 4, seconds: 5 })
  assert.equal(countdownParts('2026-12-24T00:00:00Z', now).past, true)
  assert.equal(countdownParts('not a date', now).past, true)
})
