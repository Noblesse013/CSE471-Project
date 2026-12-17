// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { formatUsd, parseRateInput, priceLabel, rateText, usdToBdt } from './exchangeRate.js'

test('accepts a positive rate with up to 4 decimals', () => {
  assert.deepEqual(parseRateInput('122'), { rate: 122 })
  assert.deepEqual(parseRateInput(' 121.3333 '), { rate: 121.3333 })
  assert.deepEqual(parseRateInput(118.5), { rate: 118.5 })
})

test('refuses missing, zero, negative, non-number, out-of-range and over-precise rates', () => {
  for (const input of ['', '   ', null, undefined]) assert.match(parseRateInput(input).error, /Enter the rate/)
  for (const input of ['abc', '-5', '12a', '1e3', '0x10', '1,000', 'NaN', 'Infinity']) {
    assert.ok(parseRateInput(input).error, input)
  }
  assert.match(parseRateInput('0').error, /more than 0/)
  assert.match(parseRateInput('0.5').error, /between 1 and 1000/)
  assert.match(parseRateInput('100000').error, /between 1 and 1000/)
  assert.match(parseRateInput('122.12345').error, /4 decimals/)
})

test('converts USD to BDT like the server, rounded to paisa', () => {
  assert.equal(usdToBdt(5, 122), 610)
  assert.equal(usdToBdt(5, 121.3333), 606.67)
  assert.equal(usdToBdt(0, 122), 0)
})

test('labels show BDT first with USD for reference', () => {
  assert.deepEqual(priceLabel(5, 122), { amountBdt: 610, text: '৳610 ($5)' })
  assert.equal(priceLabel(4.5, 120).text, '৳540 ($4.50)')
  assert.equal(priceLabel(5, null), null, 'nothing until the rate is known')
  assert.equal(formatUsd(10), '$10')
  assert.equal(rateText(121.3333), '1 USD = ৳121.3333')
})
