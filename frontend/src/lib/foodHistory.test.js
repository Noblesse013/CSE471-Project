import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  HISTORY_KINDS, historyKindLabel, historyProblem, historyQuery, historyRows, historyStatusLabel, historySummary, outcomePath,
} from './foodHistory.js'

const row = (overrides = {}) => ({
  _id: 'd1',
  pickup: 'p1',
  deliveredAt: '2026-12-12T05:00:00Z',
  foodName: 'Chicken biryani',
  unit: 'kg',
  donor: { name: 'Dana Donor' },
  coordinator: { name: 'Hope Orphanage' },
  delivered: 20,
  parts: { accepted: 15, distributed: 0, disposed: 2 },
  remaining: 3,
  status: 'in_progress',
  category: 'orphanage',
  ...overrides,
})

test('the kinds are the five the server accepts, in words', () => {
  assert.deepEqual(HISTORY_KINDS.map((kind) => kind.value), ['', 'donated', 'accepted', 'distributed', 'wasted'])
  assert.equal(historyKindLabel('wasted'), 'Wasted')
  assert.equal(historyKindLabel(''), 'Everything')
  assert.equal(historyKindLabel('made-up'), 'Everything')
  assert.equal(historyStatusLabel('awaiting'), 'Waiting for confirmation')
  assert.equal(historyStatusLabel('in_progress'), 'Partly recorded')
  assert.equal(historyStatusLabel('complete'), 'All recorded')
  assert.equal(historyStatusLabel('something-new'), 'Recorded')
})

test('the page explains bad search, dates and kind before asking the server', () => {
  assert.equal(historyProblem({}), '')
  assert.equal(historyProblem({ q: '  biryani ', from: '2026-12-01', to: '2026-12-12' }), '')
  assert.match(historyProblem({ from: '2026-02-30' }), /start date/)
  assert.match(historyProblem({ to: '12 Dec' }), /end date/)
  assert.match(historyProblem({ from: '2026-12-12', to: '2026-12-01' }), /can't be after/)
  assert.match(historyProblem({ q: 'x'.repeat(121) }), /120 characters/)
  assert.match(historyProblem({ kind: 'cooked' }), /Choose a filter/)
})

test('the query string drops empty fields and keeps page 1 out', () => {
  assert.equal(historyQuery({}), '')
  assert.equal(historyQuery({ q: '', from: '', to: '', kind: '' }), '')
  assert.equal(
    historyQuery({ q: '  biryani ', from: '2026-12-01', to: '', kind: 'wasted' }, 2),
    '?q=biryani&from=2026-12-01&kind=wasted&page=2'
  )
  assert.equal(historyQuery({ q: 'fish curry' }), '?q=fish+curry')
})

test('rows use the Dhaka day and names, with raw amounts for the page formatter', () => {
  assert.deepEqual(historyRows([row()]), [{
    id: 'd1',
    pickup: 'p1',
    date: '12 Dec 2026',
    foodName: 'Chicken biryani',
    unit: 'kg',
    donor: 'Dana Donor',
    receiver: 'Hope Orphanage',
    delivered: 20,
    accepted: 15,
    distributed: 0,
    wasted: 2,
    remaining: 3,
    status: 'in_progress',
    category: 'orphanage',
  }])
  const late = historyRows([row({ deliveredAt: '2026-12-12T19:30:00Z' })])[0]
  assert.equal(late.date, '13 Dec 2026', '01:30 in Dhaka is the next day')
  assert.equal(historyRows([row({ coordinator: null, parts: null, remaining: null })])[0].receiver, 'Unknown receiver')
  assert.deepEqual(historyRows(), [])
})

test('each record opens its outcome under History', () => {
  assert.equal(outcomePath('a03b00000000000000000001'), '/history/a03b00000000000000000001')
  assert.equal(outcomePath('a/b'), '/history/a%2Fb')
  assert.equal(outcomePath(null), null)
  assert.equal(historyRows([row({ pickup: undefined })])[0].pickup, null)
})

test('the summary counts deliveries and only shows pages when there are some', () => {
  assert.equal(historySummary(null), null)
  assert.equal(historySummary({ total: 0 }), null)
  assert.equal(historySummary({ total: 1, page: 1, pages: 1 }), '1 delivery')
  assert.equal(historySummary({ total: 12, page: 2, pages: 3 }), '12 deliveries · page 2 of 3')
})
