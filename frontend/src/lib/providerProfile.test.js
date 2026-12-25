import test from 'node:test'
import assert from 'node:assert/strict'
import { glanceFacts, goodToKnow, monthYear, similarVendors } from './providerProfile.js'

const venue = {
  _id: 'v1',
  category: 'venue',
  rating: { average: 4.5, count: 2 },
  glance: { completedBookings: 7, joinedAt: '2026-12-03T10:00:00.000Z', depositPercent: 20 },
  capacity: { minGuests: 50, maxGuests: 800 },
  outsideCatering: { allowed: true, fee: 15000 },
  credential: { status: 'approved' },
}

test('the glance tiles show the rating, events done here, guests and the joining month', () => {
  assert.deepEqual(glanceFacts(venue), [
    { label: 'Rating', value: '4.5 ★', hint: '2 reviews' },
    { label: 'Events done', value: '7', hint: 'booked through Utshob' },
    { label: 'Guests', value: '50–800', hint: 'per event' },
    { label: 'On Utshob since', value: 'Dec 2026', hint: 'documents checked by our team' },
  ])
})

test('a sample listing does not claim its documents were checked', () => {
  assert.ok(!glanceFacts({ ...venue, isSample: true }).some((f) => f.label === 'On Utshob since'))
})

test('a vendor with no reviews is "New", and tiles without data are left out', () => {
  assert.deepEqual(glanceFacts({ category: 'caterer' }), [{ label: 'Rating', value: 'New', hint: 'No reviews yet' }])
  assert.equal(glanceFacts({ rating: { average: 5, count: 1 } })[0].hint, '1 review')
  assert.equal(monthYear('not a date'), null)
})

test('good to know gives the deposit split and the venue\'s outside catering rule', () => {
  const notes = goodToKnow(venue)
  assert.ok(notes.some((n) => n.includes('20% deposit') && n.includes('other 80%')))
  assert.ok(notes.includes('Outside caterers are allowed, for a fee of ৳15,000.'))
  assert.ok(goodToKnow({ ...venue, outsideCatering: { allowed: false, fee: 0 } }).includes('Outside caterers aren\'t allowed here.'))
  assert.ok(goodToKnow({ ...venue, outsideCatering: { allowed: true, fee: 0 } }).includes('Outside caterers are allowed, at no extra fee.'))
  // A caterer has no outside catering rule, and no deposit note without the share.
  const caterer = goodToKnow({ category: 'caterer', outsideCatering: { allowed: false } })
  assert.ok(!caterer.some((n) => n.includes('Outside caterers')))
  assert.ok(!caterer.some((n) => n.includes('deposit online')))
})

test('similar vendors are others of the same type, at most three', () => {
  const list = [{ _id: 'v1', category: 'venue' }, { _id: 'v2', category: 'venue' }, { _id: 'c1', category: 'caterer' }, { _id: 'v3', category: 'venue' }, { _id: 'v4', category: 'venue' }, { _id: 'v5', category: 'venue' }]
  assert.deepEqual(similarVendors(list, venue).map((v) => v._id), ['v2', 'v3', 'v4'])
  assert.deepEqual(similarVendors(null, venue), [])
})

test('package prices for a guest count match the server: per guest × guests, flat as is, 20% deposit', async () => {
  const { packageQuote } = await import('./providerProfile.js')
  const provider = { capacity: { minGuests: 50, maxGuests: 800 }, glance: { depositPercent: 20 } }
  const perGuest = { pricingType: 'per_guest', price: 1450, minGuests: 300, maxGuests: 700 }
  assert.deepEqual(packageQuote(perGuest, provider, '300'), { fits: true, total: 435000, deposit: 87000 })
  assert.deepEqual(packageQuote(perGuest, provider, 299), { fits: false, min: 300, max: 700 })
  const flat = { pricingType: 'flat', price: 85000, minGuests: 150 }
  assert.deepEqual(packageQuote(flat, provider, 500), { fits: true, total: 85000, deposit: 17000 })
  assert.equal(packageQuote(flat, provider, 900).fits, false, "the vendor's own maximum applies when the package has none")
  assert.equal(packageQuote(flat, provider, ''), null)
  assert.equal(packageQuote(flat, provider, '2.5'), null)
  assert.equal(packageQuote({ ...perGuest, price: 333 }, provider, 301).deposit, Math.round(333 * 301 * 0.2))
})
