import { Link } from 'react-router-dom'
import { formatTaka } from '../lib/events.js'
import { CATEGORY_LABELS, SHIFT_LABELS, packageGuestsLabel, packagePriceLabel } from '../lib/providers.js'
import { PREFERENCE_LABELS, dateLabel, distanceLabel } from '../lib/providerSearch.js'

// One provider from the event search (#98). `data-provider-id` and the package ids let the
// booking step (#101) start from a card later. React escapes all provider text shown here.
export default function ProviderMatchCard({ provider, rank, date, guestCount, preferencesAsked }) {
  const distance = distanceLabel(provider.distanceKm)
  const capacity = provider.capacity || {}
  const packages = Array.isArray(provider.matchingPackages) ? provider.matchingPackages : []
  const matched = Array.isArray(provider.matchedPreferences) ? provider.matchedPreferences : []
  const shifts = Array.isArray(provider.availableShifts) ? provider.availableShifts : null
  const headingId = `provider-${provider._id}-name`

  return (
    <article
      aria-labelledby={headingId}
      data-provider-id={provider._id}
      className="flex h-full flex-col rounded-xl border border-gray-200 bg-white p-5 shadow-sm"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 id={headingId} className="text-lg font-semibold text-gray-900">
            <Link to={`/providers/${provider._id}`} className="rounded hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700">
              {provider.name || 'Unnamed provider'}
            </Link>
          </h3>
          <p className="text-sm text-gray-600">
            {CATEGORY_LABELS[provider.category] || provider.category}
            {distance && <> · {distance}</>}
          </p>
        </div>
        {rank === 0 && (
          <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800">Best match</span>
        )}
      </div>

      <dl className="mt-3 space-y-1 text-sm">
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-gray-500">Capacity</dt>
          <dd className="text-gray-900">
            {capacity.maxGuests ? `${capacity.minGuests || 1}–${capacity.maxGuests} guests` : 'Not given'}
          </dd>
        </div>
        <div className="flex flex-wrap gap-x-2">
          <dt className="text-gray-500">{date ? `Free on ${dateLabel(date)}` : 'Availability'}</dt>
          <dd className="text-gray-900">
            {shifts && shifts.length ? shifts.map((s) => SHIFT_LABELS[s] || s).join(', ') : 'Ask the provider'}
          </dd>
        </div>
        {!distance && (
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-gray-500">Distance</dt>
            <dd className="text-gray-900">Unknown</dd>
          </div>
        )}
        {preferencesAsked > 0 && (
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-gray-500">Preferences</dt>
            <dd className="text-gray-900">Matches {matched.length} of {preferencesAsked}</dd>
          </div>
        )}
      </dl>

      {matched.length > 0 && (
        <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Matched preferences">
          {matched.map((key) => (
            <li key={key} className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
              {PREFERENCE_LABELS[key] || key}
            </li>
          ))}
        </ul>
      )}

      <h4 className="mt-4 text-sm font-semibold text-gray-900">
        {packages.length === 1 ? 'Package that fits' : 'Packages that fit'}
      </h4>
      {packages.length === 0 ? (
        <p className="mt-1 text-sm text-gray-600">No package listed for this guest count.</p>
      ) : (
        <ul className="mt-1 divide-y divide-gray-100 text-sm">
          {packages.map((pkg) => (
            <li key={pkg._id} data-package-id={pkg._id} className="py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3">
                <span className="font-medium text-gray-900">{pkg.name}</span>
                <span className="font-semibold text-gray-900">{formatTaka(pkg.estimatedTotal)}</span>
              </div>
              <p className="text-xs text-gray-600">
                {packagePriceLabel(pkg)} · {packageGuestsLabel(pkg)}
                {guestCount ? ` · estimate for ${guestCount} guests` : ''}
              </p>
            </li>
          ))}
        </ul>
      )}
      {provider.outsideCateringFee > 0 && (
        <p className="mt-1 text-xs text-gray-600">
          Estimates include the {formatTaka(provider.outsideCateringFee)} outside-catering fee.
        </p>
      )}

      <div className="mt-auto pt-4">
        <Link
          to={`/providers/${provider._id}`}
          className="inline-block rounded-md border border-gray-300 px-4 py-2 text-sm text-gray-800 hover:bg-gray-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-700"
        >
          View profile<span className="sr-only">: {provider.name}</span>
        </Link>
      </div>
    </article>
  )
}
