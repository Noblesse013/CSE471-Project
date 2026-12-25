import { test } from 'node:test'
import assert from 'node:assert/strict'
import { courseCosts, foodIconFor, freshness, milestones, potSizes } from './foodArt.js'

test('dish names pick a fitting picture', () => {
  assert.equal(foodIconFor('Mutton kacchi biryani'), 'handi')
  assert.equal(foodIconFor('Borhani'), 'cha')
  assert.equal(foodIconFor('Roshogolla and mishti doi'), 'roshogolla')
  assert.equal(foodIconFor('Hot jilapi'), 'jilapi')
  assert.equal(foodIconFor('Bhapa pitha'), 'pitha')
  assert.equal(foodIconFor('Ilish bhaja'), 'ilish')
  assert.equal(foodIconFor('Mixed vegetable curry'), 'bananaLeaf')
  assert.equal(foodIconFor('Chickens'), 'handi')
})

test('unknown or empty names get the tiffin carrier', () => {
  assert.equal(foodIconFor('Leftovers from the party'), 'tiffin')
  assert.equal(foodIconFor(''), 'tiffin')
  assert.equal(foodIconFor(undefined), 'tiffin')
})

const H = 60 * 60 * 1000
const start = Date.parse('2026-12-25T10:00:00Z')

test('a post whose pickup has not opened yet is still fresh', () => {
  const f = freshness(start, start + 6 * H, start - H)
  assert.equal(f.state, 'later')
  assert.equal(f.steam, 3)
  assert.match(f.label, /^Pickup opens in 1 h$/)
})

test('steam fades as the pickup window closes', () => {
  const early = freshness(start, start + 6 * H, start + H)
  assert.equal(early.state, 'fresh')
  assert.equal(early.steam, 3)
  assert.match(early.label, /5 h left to collect/)
  const late = freshness(start, start + 6 * H, start + 5 * H)
  assert.equal(late.state, 'soon')
  assert.equal(late.steam, 1)
  const over = freshness(start, start + 6 * H, start + 7 * H)
  assert.deepEqual([over.state, over.steam, over.left], ['over', 0, 0])
})

test('a broken window counts as over', () => {
  assert.equal(freshness(start, start, start).state, 'over')
  assert.equal(freshness('nope', start, start).state, 'over')
})

test('milestones: earned stickers and the next one in each series', () => {
  const { earned, next } = milestones({ deliveries: 6, organizations: 1, peopleServed: 0 })
  assert.deepEqual(earned.map((m) => m.label), ['First delivery', 'Five deliveries', 'First home reached'])
  assert.deepEqual(next.map((m) => [m.label, m.have, m.goal]), [['Ten deliveries', 6, 10], ['Three homes reached', 1, 3]])
})

test('nothing thrown away is earned after three deliveries with no waste', () => {
  const totals = [{ unit: 'kg', wasted: 0 }, { unit: 'plate', wasted: 0 }]
  assert.ok(milestones({ deliveries: 3, organizations: 1, peopleServed: 0 }, totals).earned.some((m) => m.key === 'no-waste'))
  assert.ok(!milestones({ deliveries: 3, organizations: 1, peopleServed: 0 }, [{ unit: 'kg', wasted: 2 }]).earned.some((m) => m.key === 'no-waste'))
  assert.deepEqual(milestones(null), { earned: [], next: [] })
})

const menu = [
  { name: 'Biryani', category: 'main', unit: 'kg', plannedQuantity: 60, unitPrice: 500 },
  { name: 'Curry', category: 'side', unit: 'kg', plannedQuantity: 15, unitPrice: 200 },
  { name: 'Borhani', category: 'drink', unit: 'litre', plannedQuantity: 40, unitPrice: 100 },
]

test('pots are sized against the biggest dish in the same unit', () => {
  const sizes = potSizes(menu).map((p) => p.size)
  assert.deepEqual(sizes, [1, 0.59, 1])
})

test('the food cost splits by course, in course order', () => {
  const courses = courseCosts(menu)
  assert.deepEqual(courses.map((c) => [c.category, c.cost]), [['main', 30000], ['side', 3000], ['drink', 4000]])
  assert.equal(Math.round(courses.reduce((sum, c) => sum + c.share, 0) * 1000) / 1000, 1)
  assert.deepEqual(courseCosts([]), [])
})
