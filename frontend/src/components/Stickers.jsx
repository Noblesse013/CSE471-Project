// Festival stickers drawn for Utshob: a marigold, a ghuri (kite), a hanging lantern, a sparkle
// and a starburst stamp. Plain SVG in the theme's colours with the plum ink outline. They are
// decoration only (hidden from screen readers); size and place them with className, for example
//   <Marigold className="spin-slow absolute -right-8 -bottom-8 w-28" />
// Motion classes that suit them (index.css): spin-slow, float, swing, twinkle.

const INK = '#3a144e'
const PINK = '#ec207a'
const MARIGOLD = '#ffa812'
const MARIGOLD_LIGHT = '#ffd05a'
const ORANGE = '#f08a00'
const TURQUOISE = '#00a9a6'
const LEAF = '#2f9a45'

// Circles evenly spaced on a circle of `radius`.
function ring(count, radius, size, fill, stroke, offset = 0) {
  return Array.from({ length: count }, (_, i) => {
    const angle = ((i + offset) / count) * Math.PI * 2
    return (
      <circle
        key={i}
        cx={Math.cos(angle) * radius}
        cy={Math.sin(angle) * radius}
        r={size}
        fill={fill}
        stroke={stroke}
        strokeWidth={stroke ? 2.5 : 0}
      />
    )
  })
}

// A marigold head: rings of petals, outlined once around the outside.
export function Marigold({ className = '', petals = ORANGE, middle = MARIGOLD }) {
  return (
    <svg viewBox="-50 -50 100 100" aria-hidden="true" className={className}>
      {/* The outlined petals, then the same petals a little smaller on top, which hides the
          outlines where petals overlap and leaves one scalloped edge. */}
      {ring(12, 31, 15, petals, INK)}
      {ring(12, 31, 12.6, petals)}
      {ring(10, 18, 12, middle, null, 0.5)}
      {ring(8, 8, 9, MARIGOLD_LIGHT)}
      <circle r="6.5" fill={PINK} stroke={INK} strokeWidth="2" />
    </svg>
  )
}

// A ghuri: four coloured panels, the cross sticks, and a tail with two bows.
export function Kite({ className = '' }) {
  return (
    <svg viewBox="0 0 100 165" aria-hidden="true" className={className}>
      <path d="M50 96 C 28 110, 72 124, 48 138 S 40 154, 54 162" fill="none" stroke={INK} strokeWidth="2.5" strokeLinecap="round" />
      <path d="M44 116 l-10 -6 v12 z M44 116 l10 -6 v12 z" fill={PINK} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M50 142 l-10 -6 v12 z M50 142 l10 -6 v12 z" fill={TURQUOISE} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <path d="M50 4 L8 48 L50 48 Z" fill={PINK} />
      <path d="M50 4 L92 48 L50 48 Z" fill={MARIGOLD} />
      <path d="M8 48 L50 96 L50 48 Z" fill={TURQUOISE} />
      <path d="M92 48 L50 96 L50 48 Z" fill={LEAF} />
      <path d="M50 4 L92 48 L50 96 L8 48 Z" fill="none" stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M50 4 V96 M8 48 H92" stroke={INK} strokeWidth="2" />
    </svg>
  )
}

// A paper lantern on a string, glowing a little inside.
export function Lantern({ className = '', colour = PINK }) {
  return (
    <svg viewBox="0 0 60 124" aria-hidden="true" className={className}>
      <line x1="30" y1="0" x2="30" y2="22" stroke={INK} strokeWidth="2" />
      <rect x="19" y="20" width="22" height="9" rx="2" fill={MARIGOLD} stroke={INK} strokeWidth="2" />
      <ellipse cx="30" cy="62" rx="25" ry="34" fill={colour} stroke={INK} strokeWidth="2.5" />
      <ellipse cx="30" cy="60" rx="11" ry="20" fill={MARIGOLD_LIGHT} opacity="0.55" />
      <path d="M30 28 C 13 45, 13 80, 30 96 M30 28 C 47 45, 47 80, 30 96" fill="none" stroke={INK} strokeWidth="1.5" opacity="0.55" />
      <rect x="21" y="93" width="18" height="8" rx="2" fill={MARIGOLD} stroke={INK} strokeWidth="2" />
      <path d="M26 101 v18 M30 101 v21 M34 101 v18" stroke={ORANGE} strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  )
}

// Two balloons on curly strings, for birthdays.
export function Balloons({ className = '' }) {
  return (
    <svg viewBox="0 0 100 130" aria-hidden="true" className={className}>
      <path d="M36 70 C 30 86, 46 96, 40 128" fill="none" stroke={INK} strokeWidth="2" />
      <path d="M66 62 C 74 80, 56 92, 64 128" fill="none" stroke={INK} strokeWidth="2" />
      <ellipse cx="66" cy="36" rx="24" ry="29" fill={TURQUOISE} stroke={INK} strokeWidth="2.5" />
      <path d="M61 64 l5 -5 l5 5 z" fill={TURQUOISE} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <ellipse cx="34" cy="44" rx="24" ry="29" fill={PINK} stroke={INK} strokeWidth="2.5" />
      <path d="M29 72 l5 -5 l5 5 z" fill={PINK} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
      <ellipse cx="25" cy="33" rx="5" ry="9" fill="#fff" opacity="0.45" transform="rotate(-20 25 33)" />
      <ellipse cx="57" cy="25" rx="4.5" ry="8" fill="#fff" opacity="0.45" transform="rotate(-20 57 25)" />
    </svg>
  )
}

// A crescent moon with a small star, for Eid and Aqiqah.
export function Moon({ className = '', colour = MARIGOLD_LIGHT }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={className}>
      <path d="M62 8 A 42 42 0 1 0 92 70 A 34 34 0 1 1 62 8 Z" fill={colour} stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M78 22 l3.5 8 8 3.5 -8 3.5 -3.5 8 -3.5 -8 -8 -3.5 8 -3.5 z" fill={MARIGOLD} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
    </svg>
  )
}

// A henna leaf with its vein and a curl, for Mehendi.
export function Leaf({ className = '', colour = LEAF }) {
  return (
    <svg viewBox="0 0 100 120" aria-hidden="true" className={className}>
      <path d="M50 6 C 86 30, 88 78, 50 108 C 12 78, 14 30, 50 6 Z" fill={colour} stroke={INK} strokeWidth="3.5" strokeLinejoin="round" />
      <path d="M50 14 V 104 M50 40 L 34 28 M50 40 L 66 28 M50 62 L 30 48 M50 62 L 70 48 M50 84 L 36 72 M50 84 L 64 72" stroke={MARIGOLD_LIGHT} strokeWidth="3" strokeLinecap="round" fill="none" />
      <path d="M50 108 C 50 116, 60 118, 62 112" fill="none" stroke={INK} strokeWidth="3" strokeLinecap="round" />
    </svg>
  )
}

// A four-pointed sparkle.
export function Sparkle({ className = '', colour = MARIGOLD }) {
  return (
    <svg viewBox="0 0 100 100" aria-hidden="true" className={className}>
      <path
        d="M50 2 C 54 38, 62 46, 98 50 C 62 54, 54 62, 50 98 C 46 62, 38 54, 2 50 C 38 46, 46 38, 50 2 Z"
        fill={colour}
        stroke={INK}
        strokeWidth="4"
        strokeLinejoin="round"
      />
    </svg>
  )
}

// A starburst stamp with words in the middle ("17 days to go"). The words are real text, so
// pass `label` when the stamp says something a screen reader should hear.
const BURST_POINTS = Array.from({ length: 32 }, (_, i) => {
  const radius = i % 2 ? 41 : 49
  const angle = (i / 32) * Math.PI * 2 - Math.PI / 2
  return `${(50 + radius * Math.cos(angle)).toFixed(2)},${(50 + radius * Math.sin(angle)).toFixed(2)}`
}).join(' ')

export function Burst({ children, className = '', colour = MARIGOLD, spin = true, label }) {
  return (
    <div className={`relative grid place-items-center ${className}`} aria-label={label} role={label ? 'img' : undefined}>
      <svg viewBox="0 0 100 100" aria-hidden="true" className={`absolute inset-0 h-full w-full ${spin ? 'spin-slow' : ''}`}>
        <polygon points={BURST_POINTS} fill={colour} stroke={INK} strokeWidth="3" strokeLinejoin="round" />
      </svg>
      <div aria-hidden={label ? 'true' : undefined} className="relative text-center font-display leading-none text-ink">{children}</div>
    </div>
  )
}

// The sticker for an event's theme (EVENT_THEMES in lib/eventThemes.js names it).
const BY_NAME = {
  marigold: (className) => <Marigold className={`spin-slow ${className}`} />,
  balloons: (className) => <Balloons className={`float ${className}`} />,
  sparkle: (className) => <Sparkle className={`twinkle ${className}`} colour={MARIGOLD} />,
  lantern: (className) => <Lantern className={`swing ${className}`} colour={LEAF} />,
  kite: (className) => <Kite className={`float ${className}`} />,
  moon: (className) => <Moon className={`float ${className}`} />,
  leaf: (className) => <Leaf className={`swing ${className}`} />,
}
export function TypeSticker({ name, className = '' }) {
  return (BY_NAME[name] || BY_NAME.sparkle)(className)
}
