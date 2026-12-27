import { test } from 'node:test'
import assert from 'node:assert/strict'
import { collectBoard, urgency } from './collectNow.js'

const now = new Date('2026-12-25T12:00:00Z').getTime()
const at = (minutes) => new Date(now + minutes * 60 * 1000).toISOString()
const post = (id, startMin, endMin, remaining = 5) => ({ _id: id, pickupStart: at(startMin), pickupEnd: at(endMin), remainingQuantity: remaining })

test('how pressing a post is', () => {
  assert.equal(urgency(post('a', -60, 30), now), 'now')
  assert.equal(urgency(post('a', -60, 300), now), 'today')
  assert.equal(urgency(post('a', 30, 300), now), 'later')
  assert.equal(urgency(post('a', -60, -1), now), 'over')
  assert.equal(urgency(post('a', -60, 300, 0), now), 'over')
})

test('closing soonest first, then posts not open yet, closed ones left out', () => {
  const request = { _id: 'r1', stillNeeded: 10 }
  const matches = [
    { listing: post('later', 60, 400), score: 50 },
    { listing: post('today', -30, 240), score: 90 },
    { listing: post('urgent', -120, 20), score: 10 },
    { listing: post('gone', -120, -5), score: 99 },
  ]
  const board = collectBoard([{ request, matches }], now)
  assert.deepEqual(board.map((e) => e.match.listing._id), ['urgent', 'today', 'later'])
  assert.deepEqual(board.map((e) => e.urgency), ['now', 'today', 'later'])
})

test('a post that fits two requests shows once, for the request it fits best', () => {
  const shared = post('p', -30, 240)
  const board = collectBoard([
    { request: { _id: 'r1', stillNeeded: 4 }, matches: [{ listing: shared, score: 40 }] },
    { request: { _id: 'r2', stillNeeded: 4 }, matches: [{ listing: shared, score: 80 }] },
    { request: { _id: 'r3', stillNeeded: 0 }, matches: [{ listing: shared, score: 99 }] },
  ], now)
  assert.equal(board.length, 1)
  assert.equal(board[0].request._id, 'r2')
  assert.equal(board[0].alsoFits, 1)
})
