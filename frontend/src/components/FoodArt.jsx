// Food and festival drawings, used by the moving background and the food pages. Each doodle is
// drawn on a 48 x 48 box with the theme's ink outline. All are decoration: the words and numbers
// next to them carry the meaning, so they are hidden from screen readers.
//
//   <FoodIcon name="handi" className="w-10" />        one doodle (names: Object.keys(DOODLES))
//   <FoodPot level={0.6} name="Biryani" />            a handi whose contents fill to `level`
//   <Steam wisps={3} />                               steam rising from a hot dish
//   <Van /> <House />                                 the pickup's van and the home it goes to

import { useId } from 'react'
import { DOODLES, INK, MARIGOLD, ORANGE, PAPER, PINK, TURQUOISE, BUTTER } from './doodles.jsx'

const svgProps = { stroke: INK, strokeWidth: 2, strokeLinejoin: 'round', strokeLinecap: 'round', 'aria-hidden': true }

export function FoodIcon({ name, className = '' }) {
  return (
    <svg viewBox="0 0 48 48" className={className} {...svgProps}>
      {DOODLES[name] || DOODLES.tiffin}
    </svg>
  )
}

// An open handi seen from the side, its contents filled to `level` (0..1). The fill rises when it
// first appears and moves when the level changes (index.css: .pot-fill).
export function FoodPot({ level = 1, className = '', contents = ORANGE }) {
  const id = useId().replace(/:/g, '')
  const fill = Math.max(0, Math.min(1, level))
  return (
    <svg viewBox="0 0 64 60" className={className} {...svgProps}>
      <defs>
        <clipPath id={`pot-${id}`}>
          <path d="M12 26 h40 c0 15 -8 27 -20 27 s-20 -12 -20 -27 z" />
        </clipPath>
      </defs>
      <path d="M12 26 h40 c0 15 -8 27 -20 27 s-20 -12 -20 -27 z" fill="#fff4d1" />
      <g clipPath={`url(#pot-${id})`}>
        <rect
          x="10" y="26" width="44" height="28" fill={contents} stroke="none"
          className="pot-fill"
          style={{ transform: `scaleY(${fill})` }}
        />
        <path d="M10 26 h44" stroke="none" />
      </g>
      <path d="M12 26 h40 c0 15 -8 27 -20 27 s-20 -12 -20 -27 z" fill="none" />
      <path d="M14 36 h36" fill="none" strokeWidth="1.4" opacity="0.5" />
      <rect x="9" y="21" width="46" height="6" rx="3" fill={MARIGOLD} />
      <path d="M9 24 c-5 0 -6 6 -1 7 M55 24 c5 0 6 6 1 7" fill="none" />
    </svg>
  )
}

// Steam over a hot dish: up to three wisps, rising and fading (index.css: .steam-wisp).
export function Steam({ wisps = 3, className = '' }) {
  return (
    <svg viewBox="0 0 40 26" className={className} fill="none" stroke={INK} strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      {[8, 20, 32].map((x, i) => (
        <path
          key={x}
          d={`M${x} 24 c-4 -4 4 -7 0 -11 c-4 -4 4 -7 0 -11`}
          className="steam-wisp"
          style={{ animationDelay: `${i * -0.8}s`, opacity: i < wisps ? undefined : 0, visibility: i < wisps ? 'visible' : 'hidden' }}
        />
      ))}
    </svg>
  )
}

// The pickup van, facing right. `loaded` puts the food on its roof once it has been collected.
export function Van({ loaded = false, className = '' }) {
  return (
    <svg viewBox="0 0 72 48" className={className} {...svgProps}>
      {loaded && (
        <g transform="translate(9 0) scale(0.5)">
          {DOODLES.tiffin}
        </g>
      )}
      <rect x="4" y="18" width="38" height="20" rx="3" fill={TURQUOISE} />
      <path d="M4 27 h38" fill="none" stroke={MARIGOLD} strokeWidth="3" />
      <path d="M42 22 h12 l10 9 v7 h-22 z" fill={PINK} />
      <path d="M45 25 h8 l6 6 h-14 z" fill={PAPER} />
      <path d="M4 38 h60" fill="none" />
      <circle cx="16" cy="40" r="5.5" fill={INK} />
      <circle cx="16" cy="40" r="2" fill={PAPER} stroke="none" />
      <circle cx="52" cy="40" r="5.5" fill={INK} />
      <circle cx="52" cy="40" r="2" fill={PAPER} stroke="none" />
    </svg>
  )
}

// The home the food goes to: a little house with a heart over the door.
export function House({ className = '' }) {
  return (
    <svg viewBox="0 0 48 48" className={className} {...svgProps}>
      <path d="M8 22 L24 8 L40 22 Z" fill={PINK} />
      <rect x="11" y="22" width="26" height="20" fill={BUTTER} />
      <rect x="20" y="30" width="8" height="12" rx="1" fill={TURQUOISE} />
      <path d="M24 27.5 c-3 -2 -4 -3.5 -3 -4.8 c0.8 -1 2.2 -0.7 3 0.5 c0.8 -1.2 2.2 -1.5 3 -0.5 c1 1.3 0 2.8 -3 4.8 z" fill={PINK} strokeWidth="1.2" />
      <path d="M5 42 h38" fill="none" />
    </svg>
  )
}
