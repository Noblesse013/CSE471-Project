import assert from 'node:assert/strict'
import { test } from 'node:test'
import { addMonths, dhakaMonth, impactTiles, latestBusyMonth, monthColumns, monthLabel, monthText } from './donorImpact.js'

const impact = {
  summary: { deliveries: 3, organizations: 2, peopleServed: 55 },
  totals: [
    { unit: 'kg', deliveries: 2, delivered: 30, accepted: 15, distributed: 8, wasted: 2 },
    { unit: 'plate', deliveries: 1, delivered: 30, accepted: 30, distributed: 0, wasted: 0 },
  ],
  months: [
    { month: '2026-12', deliveries: 2, totals: [{ unit: 'kg', delivered: 10 }, { unit: 'plate', delivered: 30 }] },
    { month: '2026-11', deliveries: 1, totals: [{ unit: 'kg', delivered: 20 }] },
  ],
}

test('months are written out in words', () => {
  assert.equal(monthLabel('2026-12'), 'December 2026')
  assert.equal(monthLabel('2027-01'), 'January 2027')
  assert.equal(monthLabel('2026-13'), '2026-13')
  assert.equal(monthLabel(undefined), '')
})

test('the tiles use only the real numbers, one unit at a time', () => {
  const tiles = impactTiles(impact)
  assert.deepEqual(tiles.map((tile) => tile.value), ['30 kg', '3', '2', '55'])
  assert.equal(tiles[0].hint, 'and 30 plate')
  assert.deepEqual(impactTiles(null).map((tile) => tile.value), [null, null, null, null], 'loading shows dashes')

  const empty = impactTiles({ summary: { deliveries: 0, organizations: 0, peopleServed: 0 }, totals: [] })
  assert.deepEqual(empty.map((tile) => tile.value), ['0', '0', '0', '0'])
  assert.equal(empty[0].hint, undefined)
})

test('each month says how many deliveries and how much of each unit', () => {
  assert.equal(monthText(impact.months[0]), '2 deliveries · 10 kg, 30 plate')
  assert.equal(monthText(impact.months[1]), '1 delivery · 20 kg')
})

test('months move across years and follow the Dhaka clock', () => {
  assert.equal(addMonths('2026-01', -1), '2025-12')
  assert.equal(addMonths('2025-12', 1), '2026-01')
  assert.equal(addMonths('2026-12', -11), '2026-01')
  assert.equal(dhakaMonth(new Date('2026-11-30T18:30:00Z')), '2026-12')
})

test('the month chart shows the last 6 months, quiet ones included', () => {
  const months = [
    { month: '2026-12', deliveries: 4, totals: [{ unit: 'kg', delivered: 57 }] },
    { month: '2026-10', deliveries: 2, totals: [{ unit: 'plate', delivered: 40 }] },
  ]
  const columns = monthColumns(months, '2026-12')
  assert.deepEqual(columns.map((c) => c.short), ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'])
  assert.deepEqual(columns.map((c) => c.height), [0, 0, 0, 50, 0, 100])
  assert.deepEqual(columns.map((c) => c.year), ['2026', '', '', '', '', ''])
  assert.deepEqual(columns[3].totals, [{ unit: 'plate', delivered: 40 }])
  assert.equal(latestBusyMonth(columns), '2026-12')
})

test('older deliveries stretch the chart back, at most 12 months', () => {
  const columns = monthColumns([{ month: '2026-03', deliveries: 1, totals: [] }], '2026-12')
  assert.equal(columns.length, 10)
  assert.equal(columns[0].month, '2026-03')
  const capped = monthColumns([{ month: '2024-11', deliveries: 1, totals: [] }], '2026-02')
  assert.equal(capped.length, 12)
  assert.deepEqual([capped[0].month, capped[0].year, capped[11].month], ['2025-03', '2025', '2026-02'])
  assert.equal(capped.find((c) => c.month === '2026-01').year, '2026')
})

test('with no deliveries the chart is flat and this month is picked', () => {
  const columns = monthColumns([], '2026-12')
  assert.ok(columns.every((c) => c.height === 0))
  assert.equal(latestBusyMonth(columns), '2026-12')
})
