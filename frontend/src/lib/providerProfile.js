// The "At a glance" tiles and the "Good to know" notes on a vendor's profile (/providers/:id).
// Only facts Utshob itself knows (reviews, bookings done here, the booking rules), never what a
// vendor says about itself, so a host can trust them. Pure, so they can be tested with node --test.
import { formatTaka } from './events.js'

// The categories that host events in their own space (backend/models/Provider.js).
const HOSTING = ['venue', 'restaurant']

// "Dec 2026" in Dhaka time, or null for a missing or bad date.
export function monthYear(value) {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return null
  return date.toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'Asia/Dhaka' })
}

// [{ label, value, hint }] for the tiles; a tile without data is left out.
export function glanceFacts(provider) {
  const rating = provider.rating || { average: null, count: 0 }
  const glance = provider.glance || {}
  const capacity = provider.capacity || {}
  const facts = [
    rating.count > 0
      ? { label: 'Rating', value: `${rating.average} ★`, hint: `${rating.count} ${rating.count === 1 ? 'review' : 'reviews'}` }
      : { label: 'Rating', value: 'New', hint: 'No reviews yet' },
  ]
  if (typeof glance.completedBookings === 'number') {
    facts.push({ label: 'Events done', value: String(glance.completedBookings), hint: 'booked through Utshob' })
  }
  if (capacity.maxGuests > 0) {
    facts.push({ label: 'Guests', value: `${capacity.minGuests || 1}–${capacity.maxGuests}`, hint: 'per event' })
  }
  const since = monthYear(glance.joinedAt)
  const checked = provider.credential && provider.credential.status === 'approved'
  if (since && !provider.isSample) facts.push({ label: 'On Utshob since', value: since, hint: checked ? 'documents checked by our team' : 'documents not checked yet' })
  return facts
}

// The booking rules that apply to this vendor, in plain words.
export function goodToKnow(provider) {
  const glance = provider.glance || {}
  const percent = Number(glance.depositPercent)
  const notes = ['Prices here are starting prices. The vendor confirms the full price in a quote before you book.']
  if (percent > 0 && percent < 100) {
    notes.push(`You can pay a ${percent}% deposit online when you book. The other ${100 - percent}% is paid to the vendor, and the booking page shows what is still due.`)
  }
  notes.push('Either of you can cancel a booking, giving a reason. A deposit already paid isn\'t refunded through Utshob, so agree on it with the vendor first.')
  if (HOSTING.includes(provider.category) && provider.outsideCatering) {
    const { allowed, fee } = provider.outsideCatering
    if (!allowed) notes.push('Outside caterers aren\'t allowed here.')
    else if (fee > 0) notes.push(`Outside caterers are allowed, for a fee of ${formatTaka(fee)}.`)
    else notes.push('Outside caterers are allowed, at no extra fee.')
  }
  notes.push('Reviews come only from hosts whose booking here was completed.')
  return notes
}

// Up to `limit` other vendors of the same type for "Similar vendors", from a search result.
export function similarVendors(vendors, provider, limit = 3) {
  return (vendors || []).filter((v) => v && String(v._id) !== String(provider._id) && v.category === provider.category).slice(0, limit)
}

// The price of one package for a guest count typed on the profile, worked out the same way as
// the server (utils/packagePrice.js and depositFor in utils/bookings.js):
//   { fits: true, total, deposit }   per guest: price × guests; flat: the price
//   { fits: false, min, max }        the package doesn't take that many (or that few) guests
//   null                             nothing usable typed yet
export function packageQuote(pkg, provider, guests) {
  const n = Number(guests)
  if (!Number.isSafeInteger(n) || n < 1 || !pkg || !Number.isSafeInteger(pkg.price)) return null
  const min = pkg.minGuests || 1
  const max = pkg.maxGuests ?? (provider && provider.capacity && provider.capacity.maxGuests) ?? null
  if (n < min || (max != null && n > max)) return { fits: false, min, max }
  const total = pkg.pricingType === 'per_guest' ? pkg.price * n : pkg.price
  const percent = Number(provider && provider.glance && provider.glance.depositPercent) || 20
  return { fits: true, total, deposit: Math.round((total * percent) / 100) }
}
