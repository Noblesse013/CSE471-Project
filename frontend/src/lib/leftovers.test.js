import { test } from 'node:test'
import assert from 'node:assert/strict'
import { eaterLimit, leftoverEstimate, likelyEaters, plannedAmount, prefillFrom, sharePath } from './leftovers.js'

const event = {
  guestCount: 100,
  rsvpSummary: { attending: 60, maybe: 10 },
  menu: [
    { _id: 'a', name: 'Kacchi biryani', unit: 'kg', portionPerGuest: 0.3, plannedQuantity: 30, dietaryTags: ['halal'] },
    { _id: 'b', name: 'Borhani', unit: 'litre', portionPerGuest: 0.25, plannedQuantity: 0, category: 'drink' },
    { _id: 'c', name: 'Roshogolla', unit: 'piece', portionPerGuest: 2, plannedQuantity: 0, category: 'dessert' },
  ],
}
const decimals = (unit) => unit === 'kg' || unit === 'litre'

test('the amount made is the food plan, or a portion for every guest', () => {
  assert.equal(plannedAmount(event.menu[0], 100), 30)
  assert.equal(plannedAmount(event.menu[1], 100), 25)
  assert.equal(plannedAmount({ portionPerGuest: 1 }, undefined), 0)
})

test('the first guess of who ate is the yes and maybe replies, else everyone invited', () => {
  assert.equal(likelyEaters(event), 70)
  assert.equal(likelyEaters({ guestCount: 40, rsvpSummary: { attending: 0, maybe: 0 } }), 40)
  assert.equal(likelyEaters({ guestCount: 40 }), 40)
})

test('the slider goes a little past the most the food was made for', () => {
  assert.equal(eaterLimit(event), 120)
  assert.equal(eaterLimit({ guestCount: 3, menu: [] }), 10)
})

test('what is left is what was made minus what the eaters had, rounded down', () => {
  const left = Object.fromEntries(leftoverEstimate(event, 70, decimals).map((d) => [d.name, d.left]))
  assert.deepEqual(left, { 'Kacchi biryani': 9, Borhani: 7.5, Roshogolla: 60 })
  // More people than the food was made for: nothing left, never below zero.
  assert.ok(leftoverEstimate(event, 500, decimals).every((d) => d.left === 0))
  // Whole items are never split.
  assert.equal(leftoverEstimate(event, 99.5, decimals).find((d) => d.name === 'Roshogolla').left, 1)
})

test('dishes with the most left come first, ties in menu order', () => {
  assert.deepEqual(leftoverEstimate(event, 99.5, decimals).map((d) => d.name), ['Roshogolla', 'Borhani', 'Kacchi biryani'])
  assert.deepEqual(leftoverEstimate(event, 70, decimals).map((d) => d.name), ['Kacchi biryani', 'Borhani', 'Roshogolla'])
})

test('a dish becomes a link that fills in the food post, and back', () => {
  const dish = leftoverEstimate(event, 70, decimals).find((d) => d.name === 'Kacchi biryani')
  const path = sharePath('e1', dish, 'Shapla Hall, Dhaka')
  assert.equal(path, '/food/new?eventId=e1&dish=Kacchi+biryani&qty=9&unit=kg&tags=halal&where=Shapla+Hall%2C+Dhaka')
  const now = new Date('2026-12-25T10:07:00Z')
  const values = prefillFrom(new URL(path, 'http://x').searchParams, now)
  assert.equal(values.title, 'Kacchi biryani')
  assert.equal(values.quantity, '9')
  assert.equal(values.unit, 'kg')
  assert.deepEqual(values.dietaryTags, ['halal'])
  assert.equal(values.address, 'Shapla Hall, Dhaka')
  assert.equal(values.pickupStart.toISOString(), '2026-12-25T10:15:00.000Z')
  assert.equal(values.pickupEnd.toISOString(), '2026-12-25T13:15:00.000Z')
  assert.equal(prefillFrom(new URLSearchParams('eventId=e1')), null)
})
