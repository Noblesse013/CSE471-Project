import { useEffect, useRef } from 'react'
import { celebrate } from '../lib/confetti.js'
import { prefersReducedMotion } from '../lib/motion.js'

// The moving background behind every page: three soft colour glows that drift slowly, and a
// gentle shower of marigold petals, confetti and sparkles falling past. It sits behind the
// content (cards are solid paper, so it only shows in the gaps), and moves a little with the
// mouse. A click on an empty part of the page throws a handful of confetti.
// For people who ask for less motion, the glows stay still and nothing falls (index.css).

const PINK = '#ec207a'
const MARIGOLD = '#ffa812'
const ORANGE = '#f08a00'
const TURQUOISE = '#00a9a6'
const LEAF = '#2f9a45'
const BUTTER = '#ffd05a'

// Each shape is drawn on a 20 x 20 box.
const SHAPES = {
  petal: (colour) => <path d="M10 1 C 16 6, 16 14, 10 19 C 4 14, 4 6, 10 1 Z" fill={colour} />,
  flower: (colour) => (
    <g fill={colour}>
      {[0, 72, 144, 216, 288].map((angle) => <ellipse key={angle} cx="10" cy="5" rx="3.6" ry="5" transform={`rotate(${angle} 10 10)`} />)}
      <circle cx="10" cy="10" r="2.8" fill={BUTTER} />
    </g>
  ),
  sparkle: (colour) => <path d="M10 0 C 11 7, 13 9, 20 10 C 13 11, 11 13, 10 20 C 9 13, 7 11, 0 10 C 7 9, 9 7, 10 0 Z" fill={colour} />,
  strip: (colour) => <rect x="7" y="1" width="6" height="18" rx="2" fill={colour} />,
  ring: (colour) => <circle cx="10" cy="10" r="6.5" fill="none" stroke={colour} strokeWidth="3.5" />,
}

// Where each piece falls: across the page (left, %), its size (px), how long one fall takes and
// how far through it starts (s, so the shower is already going when the page opens).
const PIECES = [
  ['petal', MARIGOLD, 4, 18, 26, -3], ['sparkle', PINK, 11, 14, 31, -18], ['flower', ORANGE, 19, 22, 34, -9],
  ['strip', TURQUOISE, 27, 12, 24, -14], ['petal', PINK, 34, 16, 29, -23], ['ring', MARIGOLD, 42, 14, 33, -5],
  ['flower', PINK, 49, 18, 37, -27], ['petal', ORANGE, 56, 20, 27, -11], ['sparkle', TURQUOISE, 63, 12, 30, -2],
  ['strip', PINK, 70, 12, 25, -20], ['flower', MARIGOLD, 77, 24, 36, -15], ['petal', LEAF, 84, 15, 28, -7],
  ['sparkle', MARIGOLD, 91, 16, 32, -25], ['strip', MARIGOLD, 97, 11, 26, -12], ['ring', TURQUOISE, 8, 12, 35, -30],
  ['petal', PINK, 23, 14, 30, -6], ['sparkle', LEAF, 38, 11, 27, -16], ['petal', MARIGOLD, 52, 17, 33, -21],
  ['strip', LEAF, 66, 11, 29, -4], ['flower', TURQUOISE, 74, 16, 38, -33], ['petal', ORANGE, 88, 19, 31, -19],
  ['ring', PINK, 60, 13, 34, -10], ['flower', PINK, 15, 20, 40, -36], ['petal', TURQUOISE, 45, 15, 28, -13],
  ['sparkle', ORANGE, 81, 14, 35, -28], ['flower', LEAF, 31, 17, 39, -24], ['petal', MARIGOLD, 94, 16, 30, -1],
  ['strip', ORANGE, 2, 11, 27, -22],
]
// The sizes above are for a phone; wider screens draw every piece a little bigger (index.css).
const SCALE = 'var(--piece-scale, 1)'

// Clicks on these are the page's own; only a click on empty background throws confetti.
const OWN_CLICKS = 'a, button, input, select, textarea, label, summary, dialog, [role="dialog"], [role="menu"], .card, form, table, nav, header, [contenteditable]'

export default function FestiveBackdrop() {
  const ref = useRef(null)

  useEffect(() => {
    const layer = ref.current
    if (!layer) return undefined
    let frame = 0
    let last = null

    // The layers lean a little towards the mouse (--px, --py go from -1 to 1).
    function paint() {
      frame = 0
      if (!last) return
      layer.style.setProperty('--px', ((last.clientX / window.innerWidth) * 2 - 1).toFixed(3))
      layer.style.setProperty('--py', ((last.clientY / window.innerHeight) * 2 - 1).toFixed(3))
    }
    function onMove(event) {
      if (event.pointerType !== 'mouse' || prefersReducedMotion()) return
      last = event
      if (!frame) frame = requestAnimationFrame(paint)
    }
    function onClick(event) {
      if (event.button !== 0 || !(event.target instanceof Element) || event.target.closest(OWN_CLICKS)) return
      if (String(window.getSelection && window.getSelection()).length) return
      celebrate({ x: event.clientX / window.innerWidth, y: event.clientY / window.innerHeight, count: 28 })
    }

    window.addEventListener('pointermove', onMove, { passive: true })
    document.addEventListener('click', onClick)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('pointermove', onMove)
      document.removeEventListener('click', onClick)
    }
  }, [])

  return (
    <div ref={ref} aria-hidden="true" className="backdrop">
      <div className="backdrop-glows">
        <span className="glow glow-pink" />
        <span className="glow glow-marigold" />
        <span className="glow glow-turquoise" />
      </div>
      <div className="backdrop-shower">
        {PIECES.map(([shape, colour, left, size, duration, delay], i) => (
          <span
            key={i}
            className="piece"
            style={{ left: `${left}%`, width: `calc(${size}px * ${SCALE})`, height: `calc(${size}px * ${SCALE})`, animationDuration: `${duration}s`, animationDelay: `${delay}s` }}
          >
            <svg viewBox="0 0 20 20" className="piece-spin" style={{ animationDuration: `${6 + (i % 5) * 1.7}s`, animationDirection: i % 2 ? 'reverse' : 'normal' }}>
              {SHAPES[shape](colour)}
            </svg>
          </span>
        ))}
      </div>
    </div>
  )
}
