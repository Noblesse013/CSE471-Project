import { useState } from 'react'
import { AnimatedNumber } from './Motion.jsx'
import { formatTaka } from '../lib/events.js'
import { packageQuote } from '../lib/providerProfile.js'
import { packageGuestsLabel, packagePriceLabel } from '../lib/providers.js'

// The packages on a vendor's profile, with a guest count at the top: as it changes, every
// package's total and the deposit due now roll to the new amounts, and the cheapest package
// that takes that many guests is marked. The maths is packageQuote (lib/providerProfile.js).
export default function PackagePrices({ provider, packages }) {
  const capacity = provider.capacity || {}
  const [guests, setGuests] = useState(() => String(startingGuests(capacity)))
  const quotes = packages.map((pkg) => packageQuote(pkg, provider, guests))
  const fitting = quotes.filter((q) => q && q.fits).map((q) => q.total)
  const best = fitting.length > 1 ? Math.min(...fitting) : null
  const percent = Number(provider.glance && provider.glance.depositPercent) || 20
  const step = Number(guests) >= 200 ? 50 : 10
  const nudge = (by) => setGuests((old) => String(Math.max(1, (Number(old) || 0) + by)))

  return (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-3 rounded-[14px] border-2 border-ink/15 bg-paper p-3">
        <label htmlFor="quote-guests" className="text-sm font-semibold text-ink">How many guests?</label>
        <div className="flex items-center gap-1">
          <button type="button" onClick={() => nudge(-step)} aria-label={`${step} fewer guests`} className="press grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-white font-display text-lg leading-none">−</button>
          <input
            id="quote-guests"
            type="number"
            inputMode="numeric"
            min={1}
            max={100000}
            value={guests}
            onChange={(event) => setGuests(event.target.value.replace(/[^\d]/g, '').slice(0, 6))}
            className="input h-9 w-24 text-center font-display tabular-nums"
          />
          <button type="button" onClick={() => nudge(step)} aria-label={`${step} more guests`} className="press grid h-9 w-9 place-items-center rounded-full border-2 border-ink bg-white font-display text-lg leading-none">+</button>
        </div>
        <p className="text-xs text-gray-600">Totals change as you type. Starting prices; the vendor confirms the real one.</p>
      </div>

      <ul className="mt-3 space-y-3">
        {packages.map((pkg, i) => {
          const quote = quotes[i]
          const isBest = quote && quote.fits && quote.total === best
          return (
            <li key={pkg._id} className={`card p-4 transition-shadow ${isBest ? 'ring-4 ring-marigold/70' : ''}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-medium text-gray-900">
                  {pkg.name}
                  {isBest && <span className="ml-2 rounded-full bg-marigold px-2 py-0.5 align-middle text-[11px] font-bold text-ink">Best price</span>}
                </h3>
                {/* "৳400 per guest" or "৳80,000 flat" (#17) */}
                <p className="font-semibold text-emerald-800">{packagePriceLabel(pkg)}</p>
              </div>
              {pkg.description && <p className="mt-1 text-sm text-gray-700">{pkg.description}</p>}
              <p className="mt-1 text-sm text-gray-600">{packageGuestsLabel(pkg)}</p>
              {quote && (quote.fits ? (
                <dl className="mt-3 flex flex-wrap gap-x-6 gap-y-1 rounded-lg bg-emerald-50 px-3 py-2 text-sm">
                  <div className="flex items-baseline gap-2">
                    <dt className="text-emerald-900">Total</dt>
                    <dd className="font-display text-lg text-emerald-900"><AnimatedNumber value={formatTaka(quote.total)} duration={500} /></dd>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <dt className="text-emerald-900">{`Deposit now (${percent}%)`}</dt>
                    <dd className="font-display text-lg text-emerald-900"><AnimatedNumber value={formatTaka(quote.deposit)} duration={500} /></dd>
                  </div>
                </dl>
              ) : (
                <p className="mt-3 rounded-lg bg-gray-100 px-3 py-2 text-sm text-gray-600">Not for this many guests.</p>
              ))}
              {(pkg.inclusions || []).length > 0 && (
                <ul className="mt-2 flex flex-wrap gap-2">
                  {pkg.inclusions.map((item) => (
                    <li key={item} className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs text-gray-700">{item}</li>
                  ))}
                </ul>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

// A guest count to start from: 100, or the vendor's own range when 100 doesn't fit it.
function startingGuests({ minGuests, maxGuests }) {
  const low = minGuests || 1
  const high = maxGuests || Infinity
  return Math.min(Math.max(100, low), high)
}
