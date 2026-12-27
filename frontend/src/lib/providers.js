// Vendor (provider) profile lists and helpers (#16). The values must match backend/models/Provider.js.
import { formatTaka } from './events.js'

export const PROVIDER_CATEGORIES = [
  { value: 'restaurant', label: 'Restaurant', description: 'Hosts events in its own dining space.' },
  { value: 'caterer', label: 'Caterer', description: 'Cooks and serves food at any venue.' },
  { value: 'venue', label: 'Venue', description: 'A hall or space for events.' },
  { value: 'event_planner', label: 'Event planner', description: 'Plans and manages the whole event.' },
]
export const CATEGORY_LABELS = Object.fromEntries(PROVIDER_CATEGORIES.map((c) => [c.value, c.label]))

// Approval of the business documents (credential.status, the main approval status, decided in #35).
export const CREDENTIAL_STYLES = {
  not_submitted: { label: 'Not submitted', className: 'bg-gray-100 text-gray-700' },
  pending: { label: 'Pending', className: 'bg-amber-100 text-amber-800' },
  approved: { label: 'Approved', className: 'bg-emerald-100 text-emerald-800' },
  rejected: { label: 'Rejected', className: 'bg-red-100 text-red-700' },
}

// Business documents (#19). Same rules as the backend (Provider.REQUIRED_DOCUMENT_TYPES,
// CREDENTIAL_FILE_TYPES, MAX_DOCUMENT_BYTES): the server checks them again.
export const REQUIRED_DOCUMENTS = [
  { type: 'trade_license', label: 'Trade license', description: 'Your business registration from the city corporation or municipality.' },
  { type: 'tax_certificate', label: 'Tax certificate', description: 'TIN certificate or a recent tax return.' },
  { type: 'food_safety_license', label: 'Food safety / health certificate', description: 'From the food safety or health authority.' },
]
export const DOCUMENT_TYPE_LABELS = {
  ...Object.fromEntries(REQUIRED_DOCUMENTS.map((d) => [d.type, d.label])),
  national_id: 'National ID',
  venue_permit: 'Venue permit',
  other: 'Other document',
}
export const DOCUMENT_FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png']
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024

// 3500000 -> "3.3 MB", 20000 -> "20 KB"
export function fileSizeLabel(bytes) {
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`
}

// Photos: same limits as the backend (utils/upload.js and Provider.photos).
export const MAX_PHOTOS = 6
export const MAX_PHOTO_BYTES = 2 * 1024 * 1024
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'image/webp']

export const SHIFT_LABELS = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' }

// What the profile form holds (all text, as inputs give it) for a provider from the API, or a new one.
export function providerFormValues(provider, { email = '' } = {}) {
  const location = (provider && provider.location) || {}
  const coordinate = (n) => (n === null || n === undefined ? '' : String(n))
  return {
    name: provider ? provider.name : '',
    category: provider ? provider.category : '',
    description: provider ? provider.description : '',
    email: provider ? provider.email : email,
    phone: provider ? provider.phone : '',
    location: {
      address: location.address || '',
      area: location.area || '',
      city: location.city || '',
      lat: coordinate(location.lat),
      lon: coordinate(location.lon),
    },
  }
}

// A link that opens the spot on OpenStreetMap.
// A vendor's public profile address: /vendors/<slug> (readable; see backend utils/slugs.js), or
// its id for an older record without one. Old /providers/<id> links still open and move here.
export function vendorPath(vendor) {
  const ref = vendor && (vendor.slug || vendor._id || vendor.id)
  return ref ? `/vendors/${ref}` : '/vendors'
}

// A booking's address: its reference (BK-2026-7F3K9Q) when it has one, else its id.
export const bookingPath = (booking) => `/bookings/${booking.reference || booking.id}`

export function mapUrl({ lat, lon }) {
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=17/${lat}/${lon}`
}

// Packages (#17): same rules as the backend (models/Provider.js and utils/packagePrice.js).
// Money is always BDT in whole taka.
export const PRICING_TYPES = [
  { value: 'per_guest', label: 'Per guest', description: 'The price is multiplied by the number of guests.' },
  { value: 'flat', label: 'Flat price', description: 'One price for the whole event, whatever the guest count.' },
]
export const MAX_PACKAGE_PRICE = 10000000
export const MAX_INCLUSIONS = 20

// What a package costs a host: price × guests (per guest) or price (flat). Same math as
// backend/utils/packagePrice.js. null when it can't be worked out.
export function packageTotal(pkg, guests) {
  if (!pkg || !Number.isSafeInteger(pkg.price) || pkg.price < 0) return null
  if (pkg.pricingType === 'flat') return pkg.price
  if (pkg.pricingType !== 'per_guest' || !Number.isSafeInteger(guests) || guests < 1) return null
  return pkg.price * guests
}

// "৳400 per guest" or "৳80,000 flat"
export function packagePriceLabel(pkg) {
  return `${formatTaka(pkg.price)} ${pkg.pricingType === 'per_guest' ? 'per guest' : 'flat'}`
}

// "50–200 guests", or "From 50 guests" when there is no upper limit.
export function packageGuestsLabel(pkg) {
  return pkg.maxGuests ? `${pkg.minGuests}–${pkg.maxGuests} guests` : `From ${pkg.minGuests} guests`
}

// What the package form holds (text, as inputs give it) for a package from the API, or a new one.
export function packageFormValues(pkg) {
  return {
    name: pkg ? pkg.name : '',
    description: pkg ? pkg.description : '',
    pricingType: pkg ? pkg.pricingType : '',
    price: pkg ? String(pkg.price) : '',
    minGuests: pkg ? String(pkg.minGuests) : '1',
    maxGuests: pkg && pkg.maxGuests ? String(pkg.maxGuests) : '',
    inclusions: pkg ? [...pkg.inclusions] : [],
  }
}
