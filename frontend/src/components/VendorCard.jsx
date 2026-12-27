import { Link } from 'react-router-dom'
import { formatTaka } from '../lib/events.js'
import { CATEGORY_LABELS } from '../lib/providers.js'
import { VENDOR_PHOTOS } from '../lib/photos.js'
import { ratingText } from '../lib/reviews.js'
import { Photo } from './Photo.jsx'

// Soft tile colours for vendors without a photo, one per type, so the grid still has colour.
const TILE_BY_CATEGORY = {
  venue: 'bg-indigo-50 text-indigo-900',
  caterer: 'bg-amber-50 text-amber-900',
  restaurant: 'bg-rose-50 text-rose-900',
  event_planner: 'bg-emerald-50 text-emerald-900',
}

// "Gulshan, Dhaka", or null when the vendor hasn't given a place.
function placeLabel(location) {
  if (!location) return null
  const { area, city } = location
  return [area, area === city ? null : city].filter(Boolean).join(', ') || location.address || null
}

function HeartIcon({ filled }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round">
      <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z" />
    </svg>
  )
}

// One vendor in the /vendors grid: photo, the Verified badge, a save heart, the facts a host
// compares (type, area, guests, starting price) and one action. Every vendor the public search
// returns is admin-approved (isBookable), so the badge is always true there. The vendor dashboard
// shows a vendor their own card: it passes `verified` from their status and no onToggleSave.
export default function VendorCard({ vendor, saved, onToggleSave, verified = true, as: Tag = 'li' }) {
  const place = placeLabel(vendor.location)
  const capacity = vendor.capacity || {}
  const typeLabel = CATEGORY_LABELS[vendor.category] || vendor.category || 'Vendor'
  const name = vendor.name || 'Unnamed vendor'
  const facts = [typeLabel, place, capacity.maxGuests > 0 ? `up to ${capacity.maxGuests} guests` : null].filter(Boolean)

  return (
    <Tag className="card tilt-3d group flex flex-col overflow-hidden">
      <div className="relative aspect-[4/3] overflow-hidden">
        {vendor.photo ? (
          <img src={vendor.photo} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105" />
        ) : (
          // No photo of their own yet: an example photo of the kind of vendor, marked as one, and
          // if that is missing too, a coloured tile with their name.
          <Photo
            srcs={VENDOR_PHOTOS[vendor.category]}
            className="h-full w-full object-cover transition-transform duration-500 motion-safe:group-hover:scale-105"
            fallback={
              <div aria-hidden="true" className={`flex h-full w-full items-center justify-center px-6 text-center font-serif text-2xl font-bold transition-transform duration-500 motion-safe:group-hover:scale-105 ${TILE_BY_CATEGORY[vendor.category] || 'bg-gray-50 text-gray-800'}`}>
                {name}
              </div>
            }
          />
        )}
        {!vendor.photo && VENDOR_PHOTOS[vendor.category] && (
          <span className="absolute bottom-2 left-2 rounded-full border border-ink bg-paper/95 px-2 py-0.5 text-[11px] font-semibold text-ink">Example photo</span>
        )}
        {vendor.isSample ? (
          // Demo data: a real business's name with example photos and prices, never "Verified".
          <span className="absolute left-3 top-3 rounded-full bg-amber-50/95 px-2.5 py-1 text-xs font-semibold text-amber-900 shadow-sm">Sample listing</span>
        ) : verified && <span className="absolute left-3 top-3 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-emerald-800 shadow-sm">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M5 10.5l3 3 7-7" strokeLinecap="round" strokeLinejoin="round" /></svg>
          Verified by Utshob
        </span>}
        {onToggleSave && <button
          type="button"
          onClick={() => onToggleSave(vendor._id)}
          aria-pressed={saved}
          aria-label={saved ? `Remove ${name} from saved` : `Save ${name}`}
          className={`absolute right-2 top-2 flex h-11 w-11 items-center justify-center rounded-full bg-white/95 shadow-sm transition-colors hover:bg-white ${saved ? 'text-rose-600' : 'text-gray-800'}`}
        >
          <HeartIcon filled={saved} />
        </button>}
      </div>

      <div className="flex flex-1 flex-col p-4">
        <h2 className="text-lg font-semibold text-gray-900">
          <Link to={`/providers/${vendor._id}`} className="hover:underline">{name}</Link>
        </h2>
        <p className="mt-0.5 text-sm text-gray-600">{facts.join(' · ')}</p>
        {/* From booking reviews, so only hosts who booked through Utshob can move it. */}
        {vendor.rating && (
          vendor.rating.count > 0
            ? <p className="mt-1.5 text-sm font-semibold text-amber-700" aria-label={`Rated ${vendor.rating.average} of 5 from ${vendor.rating.count} ${vendor.rating.count === 1 ? 'review' : 'reviews'}`}>{ratingText(vendor.rating)}</p>
            : <p className="mt-1.5 text-sm text-gray-500">No reviews yet</p>
        )}
        <p className="mt-3 text-base font-semibold text-gray-900">
          {typeof vendor.lowestEstimate === 'number'
            ? <>From {formatTaka(vendor.lowestEstimate)}<span className="text-sm font-normal text-gray-500"> / event</span></>
            : <span className="text-sm font-normal text-gray-500">No packages yet</span>}
        </p>
        <Link
          to={`/providers/${vendor._id}`}
          className="mt-4 rounded-lg border border-emerald-700 px-4 py-2.5 text-center text-sm font-semibold text-emerald-800 hover:bg-emerald-50"
        >
          See packages<span className="sr-only">: {name}</span>
        </Link>
      </div>
    </Tag>
  )
}
