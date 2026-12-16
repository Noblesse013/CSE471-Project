import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  coordinatorTodos, mapsLink, nextPickup, vendorCardFromProfile, vendorChecklist, windowCountdown,
} from './dashboards.js'

test('vendor checklist marks what is done and points each missing step at its page', () => {
  const list = vendorChecklist({
    credential: { status: 'approved' },
    description: 'Hall in Gulshan',
    phone: '',
    photos: [],
    packages: [{ isActive: false }],
  })
  const done = Object.fromEntries(list.map((item) => [item.key, item.done]))
  assert.deepEqual(done, { verified: true, description: true, phone: false, photos: false, package: false })
  assert.equal(list.find((i) => i.key === 'package').to, '/vendor/packages')
  assert.equal(vendorChecklist({}).find((i) => i.key === 'package').to, '/vendor/packages/new')
})

test('vendor card preview uses the same starting price as the public search', () => {
  const card = vendorCardFromProfile({
    _id: 'p1',
    name: 'Grand Hall',
    capacity: { minGuests: 50, maxGuests: 800 },
    photos: [{ url: 'https://img/1.jpg' }, { url: 'https://img/2.jpg' }],
    packages: [
      { isActive: true, pricingType: 'per_guest', price: 1200, minGuests: 200, maxGuests: 800 },
      { isActive: true, pricingType: 'flat', price: 150000, minGuests: 100, maxGuests: 400 },
      { isActive: false, pricingType: 'flat', price: 1000, minGuests: 1 },
    ],
  })
  assert.equal(card.photo, 'https://img/1.jpg')
  assert.equal(card.lowestEstimate, 150000)
  assert.equal(vendorCardFromProfile({ packages: [] }).lowestEstimate, null)
})

test('coordinator to-dos put late pickups first and skip reservations that already have a pickup', () => {
  const todos = coordinatorTodos({
    requests: [{ _id: 'r1', status: 'pending', suggestions: { count: 2, best: { title: 'Biryani', score: 90 } } }],
    reservations: [
      { _id: 'res1', status: 'active', request: 'r2', listing: { title: 'Pulao' }, pickup: null },
      { _id: 'res2', status: 'active', request: 'r3', listing: { title: 'Khichuri' }, pickup: { status: 'assigned' } },
      { _id: 'res3', status: 'cancelled', request: 'r4', listing: { title: 'Rice' }, pickup: null },
    ],
    pickups: [
      { _id: 'p1', foodName: 'Pitha', status: 'pending' },
      { _id: 'p2', foodName: 'Halim', status: 'assigned', late: true, collector: { name: 'Sabbir' } },
    ],
  })
  assert.deepEqual(todos.map((t) => t.key), ['late-p2', 'assign-p1', 'arrange-res1', 'reserve-r1'])
  assert.equal(todos[2].to, '/food/requests/r2')
  assert.equal(todos[3].to, '/food/requests/r1#suggested-food')
  assert.deepEqual(coordinatorTodos({}), [])
})

test('collector next pickup, countdown and maps link', () => {
  const pickups = [{ _id: 'a', status: 'delivered' }, { _id: 'b', status: 'collected' }, { _id: 'c', status: 'assigned' }]
  assert.equal(nextPickup(pickups)._id, 'b')
  assert.equal(nextPickup([{ status: 'cancelled' }]), null)

  const now = Date.parse('2026-12-12T10:00:00Z')
  const at = (minutes) => new Date(now + minutes * 60000).toISOString()
  assert.equal(windowCountdown({ pickupWindowStart: at(40), pickupWindowEnd: at(100) }, now), 'Starts in 40 min')
  assert.equal(windowCountdown({ pickupWindowStart: at(-5), pickupWindowEnd: at(65) }, now), 'Window ends in 1 h 5 min')
  assert.equal(windowCountdown({ pickupWindowStart: at(-90), pickupWindowEnd: at(-30) }, now), 'Window ended')
  assert.equal(windowCountdown({}, now), '')

  assert.equal(mapsLink('Road 7, Mirpur 2'), 'https://www.google.com/maps/search/?api=1&query=Road%207%2C%20Mirpur%202')
  assert.equal(mapsLink('  '), null)
})

test('initials, short windows and the coordinator bento numbers', async () => {
  const { initials, shortWindow, coordinatorBento } = await import('./dashboards.js')
  assert.equal(initials('Sabbir Ahmed'), 'SA')
  assert.equal(initials(' tareq '), 'T')
  assert.equal(initials(''), '')

  const now = Date.parse('2026-12-11T08:00:00Z') // 2:00 PM in Dhaka
  assert.equal(shortWindow('2026-12-11T07:39:00Z', '2026-12-11T13:39:00Z', now), 'Today, 1:39 – 7:39 PM')
  assert.equal(shortWindow('2026-12-11T03:00:00Z', '2026-12-11T07:00:00Z', now), 'Today, 9:00 AM – 1:00 PM')
  assert.equal(shortWindow('2026-12-11T15:00:00Z', '2026-12-11T19:00:00Z', now), 'Today 9:00 PM – Tomorrow 1:00 AM')

  const at = '2026-12-11T07:00:00Z'
  const bento = coordinatorBento({
    now,
    pickups: [
      { status: 'pending', pickupWindowStart: at },
      { status: 'in_transit', pickupWindowStart: at },
      { status: 'delivered', pickupWindowStart: at },
      { status: 'cancelled', pickupWindowStart: at },
      { status: 'assigned', pickupWindowStart: '2026-12-09T07:00:00Z', late: true },
    ],
    requests: [{ status: 'pending' }, { status: 'matched' }],
    collectors: [
      { name: 'Sabbir', isActive: true, availability: 'available' },
      { name: 'Rafi', isActive: true, availability: 'busy' },
      { name: 'Old', isActive: false, availability: 'available' },
    ],
  })
  assert.deepEqual(bento, { today: 3, waiting: 1, moving: 1, delivered: 1, late: 1, needFood: 1, reserved: 1, available: ['Sabbir'] })
})

test('donor and host bento numbers', async () => {
  const { donorBento, hostBento, daysAway } = await import('./dashboards.js')
  const now = Date.parse('2026-12-11T08:00:00Z')
  const hour = (h) => new Date(now + h * 3600000).toISOString()
  const d = donorBento([
    { title: 'Biryani', unit: 'kg', reservedQuantity: 10, status: 'partially_reserved', pickupEnd: hour(1),
      reservations: [{ status: 'active', pickup: { _id: 'p1', status: 'collected', collector: { name: 'Sabbir' } } }] },
    { title: 'Pulao', unit: 'kg', reservedQuantity: 5, status: 'reserved', pickupEnd: hour(5),
      reservations: [{ status: 'completed', pickup: { _id: 'p2', status: 'delivered', collector: { name: 'Rafi' } } }] },
    { title: 'Boxes', unit: 'meal_box', reservedQuantity: 0, status: 'open', pickupEnd: hour(6), reservations: [] },
    { title: 'Old', unit: 'kg', reservedQuantity: 0, status: 'expired', pickupEnd: hour(-5) },
  ], now)
  assert.deepEqual(d.reservedByUnit, { kg: 15 })
  assert.equal(d.delivered, 1)
  assert.deepEqual([d.posts, d.open, d.full, d.closed, d.endingSoon], [4, 2, 1, 1, 1])
  assert.deepEqual(d.coming.map(({ key, collector, food, status }) => ({ key, collector, food, status })),
    [{ key: 'p1', collector: 'Sabbir', food: 'Biryani', status: 'collected' }])
  assert.equal(d.coming[0].post.title, 'Biryani')

  const h = hostBento([
    { title: 'Draft', when: 'upcoming', status: 'draft', rsvpSummary: { attending: 0 } },
    { title: 'Wedding', when: 'upcoming', status: 'published', rsvpSummary: { attending: 12 } },
    { title: 'Off', when: 'upcoming', status: 'cancelled', rsvpSummary: { attending: 4 } },
    { title: 'Iftar', when: 'past', status: 'completed' },
  ])
  assert.equal(h.next.title, 'Wedding')
  assert.deepEqual([h.upcoming, h.drafts, h.completed, h.attending, h.hasCompleted], [2, 1, 1, 12, true])
  assert.equal(hostBento([]).next, null)

  assert.equal(daysAway('2026-12-11T15:00:00Z', now), 'today')
  assert.equal(daysAway('2026-12-12T10:00:00Z', now), 'tomorrow')
  assert.equal(daysAway('2026-12-18T10:00:00Z', now), 'in 7 days')
  assert.equal(daysAway('2026-12-01T10:00:00Z', now), '')
})

test('pickup stages and the latest activity entry', async () => {
  const { pickupStage, lastActivity } = await import('./dashboards.js')
  assert.deepEqual(
    ['pending', 'assigned', 'collected', 'in_transit', 'delivered', 'cancelled'].map((status) => pickupStage({ status })),
    ['needs', 'assigned', 'moving', 'moving', 'done', 'cancelled'],
  )
  const last = lastActivity({ activity: [
    { type: 'created', at: '2026-12-11T07:58:00Z' },
    { type: 'status_changed', toStatus: 'collected', at: '2026-12-11T08:07:00Z' },
    { type: 'assigned', at: '2026-12-11T07:58:30Z' },
  ] })
  assert.equal(last.toStatus, 'collected')
  assert.equal(lastActivity({}), null)
})
