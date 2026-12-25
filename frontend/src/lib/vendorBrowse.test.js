import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  BUDGET_BANDS,
  inBudgetBand,
  isBudgetBand,
  parseVendorSearch,
  readSavedVendors,
  toggleSavedVendor,
  vendorSearchPath,
} from './vendorBrowse.js'

function memoryStorage() {
  const data = new Map()
  return { getItem: (k) => (data.has(k) ? data.get(k) : null), setItem: (k, v) => data.set(k, String(v)) }
}

test('budget bands cover every price once, and vendors without packages match none', () => {
  assert.equal(BUDGET_BANDS.length, 4)
  assert.ok(isBudgetBand('50k-1l'))
  assert.ok(!isBudgetBand('cheap'))
  assert.ok(inBudgetBand(24999, 'under-25k'))
  assert.ok(!inBudgetBand(25000, 'under-25k'))
  assert.ok(inBudgetBand(25000, '25k-50k'))
  assert.ok(inBudgetBand(99999, '50k-1l'))
  assert.ok(inBudgetBand(180000, '1l-plus'))
  assert.ok(!inBudgetBand(null, '1l-plus'))
  assert.ok(inBudgetBand(null, ''), 'no band chosen lets everything through')
})

test('the home search box finds a vendor type and an area', () => {
  assert.deepEqual(parseVendorSearch('Caterer in Gulshan'), { category: 'caterer', area: 'Gulshan' })
  assert.deepEqual(parseVendorSearch('wedding hall near Mirpur 10'), { category: 'venue', area: 'Mirpur 10' })
  assert.deepEqual(parseVendorSearch('event planner, Dhanmondi'), { category: 'event_planner', area: 'Dhanmondi' })
  assert.deepEqual(parseVendorSearch('Uttara'), { category: '', area: 'Uttara' })
  assert.deepEqual(parseVendorSearch('  '), { category: '', area: '' })
  assert.equal(parseVendorSearch('Hallmark Road').category, '', 'whole words only')
})

test('the home search goes to the matching vendors page', () => {
  assert.equal(vendorSearchPath('caterer in Banani'), '/vendors?category=caterer&area=Banani')
  assert.equal(vendorSearchPath('venues'), '/vendors?category=venue')
  assert.equal(vendorSearchPath('a'), null)
  assert.equal(vendorSearchPath(''), null)
})

test('saved vendors are kept in this browser and toggle on and off', () => {
  const storage = memoryStorage()
  assert.deepEqual(readSavedVendors(storage), [])
  assert.deepEqual(toggleSavedVendor('v1', storage), ['v1'])
  assert.deepEqual(toggleSavedVendor('v2', storage), ['v1', 'v2'])
  assert.deepEqual(toggleSavedVendor('v1', storage), ['v2'])
  assert.deepEqual(readSavedVendors(storage), ['v2'])
  storage.setItem('utshob.savedVendors', 'not json')
  assert.deepEqual(readSavedVendors(storage), [])
})

test('the price slider reads and writes ?min= and ?max=, and keeps old ?budget= links working', async () => {
  const { LAST_STOP, PRICE_STOPS, priceRangeFromParams, priceRangeParams, isWholeRange } = await import('./vendorBrowse.js')
  const read = (query) => priceRangeFromParams(new URLSearchParams(query))
  assert.deepEqual(read(''), [0, LAST_STOP])
  assert.ok(isWholeRange(read('min=abc&max=-4')))
  const range = read('min=20000&max=150000')
  assert.deepEqual(range.map((i) => PRICE_STOPS[i]), [20000, 150000])
  assert.deepEqual(priceRangeParams(range), { min: '20000', max: '150000' })
  assert.deepEqual(priceRangeParams([0, LAST_STOP]), { min: '', max: '' }, 'the whole range leaves the address bar clean')
  // A price between stops widens to the next stop, so nothing the old band showed is lost.
  assert.deepEqual(read('budget=25k-50k').map((i) => PRICE_STOPS[i]), [20000, 50000])
  assert.deepEqual(read('budget=1l-plus').map((i) => PRICE_STOPS[i]), [100000, Infinity])
  // The handles never cross: max at or below min still leaves one step.
  const [lo, hi] = read('min=50000&max=10000')
  assert.ok(hi > lo)
})

test('a vendor is in the range by its starting price; bars count vendors per step', async () => {
  const { LAST_STOP, inPriceRange, priceHistogram, priceRangeLabel, priceRangeFromParams } = await import('./vendorBrowse.js')
  const range = priceRangeFromParams(new URLSearchParams('min=20000&max=50000'))
  assert.ok(inPriceRange(20000, range))
  assert.ok(inPriceRange(49999, range))
  assert.ok(!inPriceRange(50000, range))
  assert.ok(!inPriceRange(null, range), 'no price: only shown with the whole range')
  assert.ok(inPriceRange(null, [0, LAST_STOP]))
  const bars = priceHistogram([100, 4999, 25000, 2000000, null])
  assert.equal(bars.length, LAST_STOP)
  assert.deepEqual([bars[0], bars[3], bars[LAST_STOP - 1]], [2, 1, 1])
  assert.equal(priceRangeLabel([0, LAST_STOP]), 'Any price')
  assert.equal(priceRangeLabel(range), '৳20,000 – ৳50,000')
  assert.equal(priceRangeLabel([0, 5]), 'Under ৳50,000')
  assert.equal(priceRangeLabel([7, LAST_STOP]), '৳1,00,000 and up')
})
