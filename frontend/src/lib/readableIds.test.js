import test from 'node:test'
import assert from 'node:assert/strict'
import { bookingPath, vendorPath } from './providers.js'

test('vendor links use the readable slug, falling back to the id for older records', () => {
  assert.equal(vendorPath({ _id: '665f00000000000000abc123', slug: 'shapla-convention-hall-dhaka' }), '/vendors/shapla-convention-hall-dhaka')
  assert.equal(vendorPath({ _id: '665f00000000000000abc123' }), '/vendors/665f00000000000000abc123')
  assert.equal(vendorPath({ id: '665f00000000000000abc123', slug: null }), '/vendors/665f00000000000000abc123', 'a quotation or booking view names it id')
  assert.equal(vendorPath(null), '/vendors')
})

test('booking links use the reference when there is one', () => {
  assert.equal(bookingPath({ id: '665f00000000000000abc123', reference: 'BK-2026-7F3K9Q' }), '/bookings/BK-2026-7F3K9Q')
  assert.equal(bookingPath({ id: '665f00000000000000abc123', reference: null }), '/bookings/665f00000000000000abc123')
})
