import { formatTaka } from '../lib/events.js'
import { formatUsd, usdToBdt } from '../lib/exchangeRate.js'
import { useExchangeRate } from '../lib/useExchangeRate.js'

// A USD price shown in BDT at the admin's current rate, with the USD amount for reference (#77):
//   <PriceBdt usd={5} />  ->  ৳610 ($5)
// The amount actually charged is decided by the server at checkout; this is only for display.
export default function PriceBdt({ usd, className = '' }) {
  const { rate, error } = useExchangeRate()
  if (rate == null) {
    return <span className={className} title={error ? `Couldn't load the exchange rate: ${error.message}` : undefined}>{formatUsd(usd)}</span>
  }
  return (
    <span className={className} title={`1 USD = ৳${rate}`}>
      <span className="font-semibold">{formatTaka(usdToBdt(usd, rate))}</span>{' '}
      <span className="text-sm text-gray-500">({formatUsd(usd)})</span>
    </span>
  )
}
