// The festival decorations of the theme, drawn with CSS (see .ticker and .bunting in index.css).
// Both are decoration only: hidden from screen readers, and still for people who ask for less motion.
//
//   <Ticker items={['Weddings', 'Birthdays', …]} />   a plum band of words that scrolls sideways
//   <Bunting count={24} />                            a string of little coloured flags

export function Ticker({ items, tilt = true, className = '' }) {
  // The words are written twice so the band can loop without a gap.
  const words = [...items, ...items]
  return (
    <div aria-hidden="true" className={`ticker ${tilt ? '-rotate-1' : ''} ${className}`}>
      <div className="ticker-track">
        {words.map((word, i) => (
          <span key={i} className="flex items-center gap-6">
            <span>{word}</span>
            <span className="ticker-dot" />
          </span>
        ))}
      </div>
    </div>
  )
}

export function Bunting({ count = 24, className = '' }) {
  return (
    <div aria-hidden="true" className={`bunting ${className}`}>
      {Array.from({ length: count }, (_, i) => <span key={i} />)}
    </div>
  )
}
