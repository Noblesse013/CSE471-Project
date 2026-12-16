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
