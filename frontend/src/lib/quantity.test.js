import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatQuantity } from './quantity.js'

test('counted units read as plurals, weights and single items do not', () => {
  const units = [{ unit: 'meal_box', label: 'meal box' }, { unit: 'kg', label: 'kg' }, { unit: 'plate', label: 'plate' }]
  assert.equal(formatQuantity(25, 'meal_box', units), '25 meal boxes')
  assert.equal(formatQuantity(1, 'meal_box', units), '1 meal box')
  assert.equal(formatQuantity(0, 'meal_box', units), '0 meal boxes')
  assert.equal(formatQuantity(30, 'plate', units), '30 plates')
  assert.equal(formatQuantity(12, 'kg', units), '12 kg')
  assert.equal(formatQuantity(3, 'tray'), '3 trays')
})
