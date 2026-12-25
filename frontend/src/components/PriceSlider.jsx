import { LAST_STOP, priceHistogram, priceRangeLabel, stopLabel } from '../lib/vendorBrowse.js'

// The two-handle "Starting price" slider on /vendors. Each handle is a real range input, so
// arrow keys, Home/End and screen readers work as usual; the bars above show how many vendors
// start in each step, and light up while they are inside the chosen range.
//
//   <PriceSlider value={[lo, hi]} onChange={setRange} prices={vendors.map((v) => v.lowestEstimate)} />
export default function PriceSlider({ value, onChange, prices }) {
  const [lo, hi] = value
  const counts = priceHistogram(prices)
  const tallest = Math.max(1, ...counts)
  const at = (index) => `${(index / LAST_STOP) * 100}%`

  // A handle can't pass the other one: they stay at least one step apart.
  const moveLow = (event) => onChange([Math.min(Number(event.target.value), hi - 1), hi])
  const moveHigh = (event) => onChange([lo, Math.max(Number(event.target.value), lo + 1)])

  return (
    <div className="price-slider">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <span id="price-label" className="text-sm font-medium text-gray-700">Starting price</span>
        <span aria-live="polite" className="font-display text-sm text-ink">{priceRangeLabel(value)}</span>
      </div>

      <div aria-hidden="true" className="mt-3 flex h-10 items-end gap-[3px]">
        {counts.map((count, i) => (
          <span
            key={i}
            className="price-bar flex-1 rounded-t-[4px]"
            data-in={i >= lo && i < hi}
            style={{ height: `${count ? 12 + (count / tallest) * 88 : 6}%` }}
          />
        ))}
      </div>

      <div className="range-dual">
        <div aria-hidden="true" className="range-track">
          <span className="range-fill" style={{ left: at(lo), right: `calc(100% - ${at(hi)})` }} />
        </div>
        <input
          type="range" min={0} max={LAST_STOP} step={1} value={lo} onChange={moveLow}
          aria-label="Lowest starting price" aria-valuetext={stopLabel(lo)}
        />
        <input
          type="range" min={0} max={LAST_STOP} step={1} value={hi} onChange={moveHigh}
          aria-label="Highest starting price" aria-valuetext={hi === LAST_STOP ? 'No limit' : stopLabel(hi)}
        />
      </div>
      <div aria-hidden="true" className="mt-1 flex justify-between text-[11px] text-gray-500">
        <span>{stopLabel(0)}</span>
        <span>{stopLabel(LAST_STOP)}</span>
      </div>
    </div>
  )
}
