// Helpers for browsing vendors: the home page search box, budget bands and saved vendors.
// Pure functions (plus a small localStorage wrapper) so they can be tested with node --test.

// Budget bands for the vendors page, in taka. A vendor falls in a band by its lowest package
// estimate ("From ৳…"); vendors with no packages yet match no band.
export const BUDGET_BANDS = [
  { value: 'under-25k', label: 'Under ৳25k', min: 0, max: 25000 },
  { value: '25k-50k', label: '৳25k – 50k', min: 25000, max: 50000 },
  { value: '50k-1l', label: '৳50k – 1 lakh', min: 50000, max: 100000 },
  { value: '1l-plus', label: '৳1 lakh +', min: 100000, max: Infinity },
]

export function isBudgetBand(value) {
  return BUDGET_BANDS.some((band) => band.value === value)
}

// true when the price is inside the band (min included, max not).
export function inBudgetBand(price, bandValue) {
  const band = BUDGET_BANDS.find((b) => b.value === bandValue)
  if (!band) return true
  if (typeof price !== 'number' || !Number.isFinite(price)) return false
  return price >= band.min && price < band.max
}

// Words people type for each vendor type. Checked whole-word, case ignored.
const CATEGORY_WORDS = {
  venue: ['venue', 'venues', 'hall', 'halls', 'convention', 'community center', 'community centre'],
  caterer: ['caterer', 'caterers', 'catering', 'food', 'biryani', 'kacchi'],
  restaurant: ['restaurant', 'restaurants', 'dining'],
  event_planner: ['planner', 'planners', 'planning', 'decor', 'decorator', 'decorators', 'decoration', 'event planner', 'wedding planner'],
}
const FILLER = new Set(['in', 'at', 'near', 'for', 'a', 'an', 'the', 'my', 'i', 'need', 'want', 'looking', 'find', 'me', 'some', 'best', 'good', 'cheap', 'and', 'of', 'around', 'wedding', 'event', 'events', 'party', 'holud', 'reception'])

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// "Caterer in Gulshan" -> { category: 'caterer', area: 'Gulshan' }
// "Mirpur" -> { category: '', area: 'Mirpur' }. The first type word found wins; the rest of the
// words, minus filler words, are the area.
export function parseVendorSearch(text) {
  let rest = ` ${String(text || '').trim()} `
  let category = ''
  for (const [value, words] of Object.entries(CATEGORY_WORDS)) {
    // Longer phrases first, so "event planner" is taken before "planner".
    for (const word of [...words].sort((a, b) => b.length - a.length)) {
      const pattern = new RegExp(`(^|[\\s,])${escape(word)}(?=$|[\\s,])`, 'i')
      if (pattern.test(rest)) {
        if (!category) category = value
        rest = rest.replace(pattern, ' ')
      }
    }
  }
  const area = rest
    .split(/[\s,]+/)
    .filter((word) => word && !FILLER.has(word.toLowerCase()))
    .join(' ')
  return { category, area }
}

// The /vendors link for a home page search, or null when nothing useful was typed.
export function vendorSearchPath(text) {
  const { category, area } = parseVendorSearch(text)
  const params = new URLSearchParams()
  if (category) params.set('category', category)
  if (area.length >= 2) params.set('area', area)
  const query = params.toString()
  return query ? `/vendors?${query}` : null
}

// Saved vendors live in this browser only (no account needed to keep a shortlist).
const SAVED_KEY = 'utshob.savedVendors'

export function readSavedVendors(storage = globalThis.localStorage) {
  try {
    const list = JSON.parse(storage.getItem(SAVED_KEY) || '[]')
    return Array.isArray(list) ? list.filter((id) => typeof id === 'string') : []
  } catch {
    return []
  }
}

// Adds or removes one vendor id and returns the new list.
export function toggleSavedVendor(id, storage = globalThis.localStorage) {
  const saved = readSavedVendors(storage)
  const next = saved.includes(id) ? saved.filter((x) => x !== id) : [...saved, id]
  try {
    storage.setItem(SAVED_KEY, JSON.stringify(next))
  } catch {
    // Private mode or full storage: the heart still flips for this visit.
  }
  return next
}

// ---------- the price slider on /vendors ----------
// The two handles move over these stops (in taka), not over every taka: small steps at the
// bottom, where most restaurants and caterers start, and big ones at the top, where halls are.
// The last stop has no upper limit ("and up").
export const PRICE_STOPS = [0, 5000, 10000, 20000, 30000, 50000, 75000, 100000, 150000, 250000, 500000, 1000000, Infinity]
export const LAST_STOP = PRICE_STOPS.length - 1

// The nearest stop at or below a price; for a "min" or "max" from the address bar.
function stopAtOrBelow(price) {
  let index = 0
  PRICE_STOPS.forEach((stop, i) => { if (price >= stop) index = i })
  return index
}

// [lo, hi] stop indexes from the address bar: ?min=20000&max=150000, or an older ?budget= band.
// Anything unreadable means the whole range.
export function priceRangeFromParams(params) {
  const band = BUDGET_BANDS.find((b) => b.value === params.get('budget'))
  const min = band ? band.min : Number(params.get('min'))
  const max = band ? band.max : Number(params.get('max'))
  const lo = Number.isFinite(min) && min > 0 ? stopAtOrBelow(min) : 0
  const hi = Number.isFinite(max) && max > 0 ? Math.max(lo + 1, Math.min(LAST_STOP, stopAtOrBelow(max) + (PRICE_STOPS.includes(max) ? 0 : 1))) : LAST_STOP
  return [Math.min(lo, LAST_STOP - 1), hi]
}

// What goes back in the address bar: nothing for the whole range.
export function priceRangeParams([lo, hi]) {
  return {
    min: lo > 0 ? String(PRICE_STOPS[lo]) : '',
    max: hi < LAST_STOP ? String(PRICE_STOPS[hi]) : '',
  }
}

export const isWholeRange = ([lo, hi]) => lo === 0 && hi === LAST_STOP

// true when the vendor's starting price is inside the range (lower stop included, upper not).
// With the whole range chosen, vendors without a price show too.
export function inPriceRange(price, [lo, hi]) {
  if (isWholeRange([lo, hi])) return true
  if (typeof price !== 'number' || !Number.isFinite(price)) return false
  return price >= PRICE_STOPS[lo] && price < PRICE_STOPS[hi]
}

// How many vendors start in each step between two stops, for the little bars above the slider.
export function priceHistogram(prices) {
  const counts = new Array(LAST_STOP).fill(0)
  for (const price of prices) {
    if (typeof price !== 'number' || !Number.isFinite(price)) continue
    counts[Math.min(LAST_STOP - 1, stopAtOrBelow(price))] += 1
  }
  return counts
}

// "৳20,000", "৳1,50,000", "৳10,00,000+" for a stop.
export function stopLabel(index) {
  const stop = PRICE_STOPS[index]
  if (stop === Infinity) return `৳${PRICE_STOPS[LAST_STOP - 1].toLocaleString('en-IN')}+`
  return `৳${stop.toLocaleString('en-IN')}`
}

// The words beside the slider: "Any price", "Under ৳50,000", "৳20,000 and up", "৳20,000 – ৳1,50,000".
export function priceRangeLabel([lo, hi]) {
  if (isWholeRange([lo, hi])) return 'Any price'
  if (lo === 0) return `Under ${stopLabel(hi)}`
  if (hi === LAST_STOP) return `${stopLabel(lo)} and up`
  return `${stopLabel(lo)} – ${stopLabel(hi)}`
}
