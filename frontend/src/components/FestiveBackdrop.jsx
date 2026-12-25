import { useEffect, useRef } from 'react'
import { celebrate } from '../lib/confetti.js'
import { prefersReducedMotion } from '../lib/motion.js'

// The moving background behind every page, telling what Utshob is about: Bangladeshi
// celebrations and the food at them, and food shared onward.
//   - Two big alpona patterns (the rice-paste floor art of Pohela Boishakh and weddings) turn
//     slowly in the corners.
//   - Doodles of festival food and culture float up like sky lanterns: biryani handi, cha,
//     roshogolla, jilapi, pitha, mango, ilish, banana leaf, shapla, prodip, ghuri, marigold, an
//     invitation and a tiffin carrier (food going on to someone who needs it).
//   - A few marigold petals fall, as at a wedding.
// Three soft colour glows drift underneath. The layers lean a little with the mouse, and a
// click on an empty part of the page throws a handful of confetti. Cards are solid paper, so all
// of this shows only in the gaps. For reduced motion the doodles stay still and nothing falls.

const INK = '#3a144e'
const PAPER = '#fffdf7'
const PINK = '#ec207a'
const BLUSH = '#ffc6dd'
const MARIGOLD = '#ffa812'
const ORANGE = '#f08a00'
const BUTTER = '#ffe390'
const TURQUOISE = '#00a9a6'
const MINT = '#c9eeea'
const LEAF = '#2f9a45'

// Each doodle is drawn on a 48 x 48 box with the theme's ink outline.
const DOODLES = {
  handi: (
    <>
      <path d="M17 9 c-2 -2 2 -3 0 -5 M24 8 c-2 -2 2 -4 0 -6 M31 9 c-2 -2 2 -3 0 -5" fill="none" />
      <path d="M12 19 c1 -7 23 -7 24 0 z" fill={PINK} />
      <circle cx="24" cy="12" r="2.2" fill={MARIGOLD} />
      <path d="M9 24 h30 c0 11 -6 18 -15 18 s-15 -7 -15 -18 z" fill={ORANGE} />
      <rect x="7" y="19" width="34" height="5" rx="2.5" fill={MARIGOLD} />
      <path d="M12 30 h24" fill="none" />
    </>
  ),
  cha: (
    <>
      <path d="M19 12 c-3 -3 3 -5 0 -8 M26 12 c-3 -3 3 -5 0 -8" fill="none" />
      <path d="M33 21 c7 0 7 10 0 10" fill="none" strokeWidth="3" />
      <ellipse cx="23" cy="40" rx="16" ry="3.5" fill={MARIGOLD} />
      <path d="M11 16 h24 v8 c0 8 -5 13 -12 13 s-12 -5 -12 -13 z" fill={PINK} />
      <path d="M13 21 h20" fill="none" stroke={PAPER} strokeWidth="2" />
    </>
  ),
  roshogolla: (
    <>
      <path d="M18 39 h12 l2 5 h-16 z" fill={TURQUOISE} />
      <circle cx="15" cy="21" r="6.5" fill={PAPER} />
      <circle cx="33" cy="21" r="6.5" fill={PAPER} />
      <circle cx="24" cy="18" r="6.5" fill={PAPER} />
      <path d="M5 23 h38 c0 10 -8 17 -19 17 s-19 -7 -19 -17 z" fill={TURQUOISE} />
      <path d="M11 29 c5 3 21 3 26 0" fill="none" stroke={PAPER} />
    </>
  ),
  jilapi: (
    <>
      <path d="M21 24 a3 3 0 0 1 6 0 a6 6 0 0 1 -12 0 a9 9 0 0 1 18 0 a12 12 0 0 1 -24 0 a15 15 0 0 1 30 0" fill="none" strokeWidth="5.5" />
      <path d="M21 24 a3 3 0 0 1 6 0 a6 6 0 0 1 -12 0 a9 9 0 0 1 18 0 a12 12 0 0 1 -24 0 a15 15 0 0 1 30 0" fill="none" stroke={ORANGE} strokeWidth="2.8" />
    </>
  ),
  pitha: (
    <>
      <ellipse cx="24" cy="34" rx="21" ry="4.5" fill={TURQUOISE} />
      <path d="M7 32 a17 17 0 0 1 34 0 z" fill={BUTTER} />
      <path d="M11.5 31 a12.5 12.5 0 0 1 25 0" fill="none" strokeDasharray="1 3.5" strokeWidth="2.4" />
    </>
  ),
  mango: (
    <>
      <path d="M28 9 c11 3 14 19 6 28 c-8 8 -23 7 -26 -3 c-3 -10 7 -13 11 -17 c3 -3 3 -7 9 -8 z" fill={MARIGOLD} />
      <ellipse cx="31" cy="22" rx="3.5" ry="6" fill={ORANGE} stroke="none" opacity="0.7" />
      <path d="M28 9 c3 -5 10 -6 13 -4 c-3 5 -9 6 -13 4 z" fill={LEAF} />
    </>
  ),
  ilish: (
    <>
      <path d="M22 31 l4 6 l3 -6" fill={TURQUOISE} />
      <path d="M37 24 l9 -8 v16 z" fill={TURQUOISE} />
      <path d="M3 24 c8 -11 26 -12 36 0 c-10 11 -28 11 -36 0 z" fill={MINT} />
      <path d="M16 18 c-2.5 4 -2.5 8 0 12" fill="none" />
      <path d="M20 21 c5 -2 10 -2 14 1" fill="none" stroke={TURQUOISE} strokeDasharray="1.5 2.5" />
      <circle cx="10.5" cy="22.5" r="1.6" fill={INK} stroke="none" />
    </>
  ),
  bananaLeaf: (
    <>
      <path d="M5 42 C 9 20, 26 7, 44 5 C 42 24, 28 39, 5 42 Z" fill={LEAF} />
      <path d="M5 42 C 18 30, 30 18, 44 5" fill="none" />
      <path d="M14 34 l-2 -8 M20 28 l-1 -9 M27 22 l0 -8 M17 32 l7 1 M24 26 l8 1 M31 19 l7 1" fill="none" strokeWidth="1.2" opacity="0.6" />
    </>
  ),
  shapla: (
    <>
      <ellipse cx="24" cy="39" rx="18" ry="4.5" fill={LEAF} />
      <path d="M24 36 C 10 34, 4 24, 6 18 C 14 20, 22 28, 24 36 Z M24 36 C 38 34, 44 24, 42 18 C 34 20, 26 28, 24 36 Z" fill={BLUSH} />
      <path d="M24 36 C 14 30, 12 18, 16 10 C 22 16, 25 26, 24 36 Z M24 36 C 34 30, 36 18, 32 10 C 26 16, 23 26, 24 36 Z" fill={PINK} />
      <path d="M24 36 C 19 28, 19 14, 24 6 C 29 14, 29 28, 24 36 Z" fill={BLUSH} />
    </>
  ),
  prodip: (
    <>
      <path d="M24 6 c6 7 6 14 0 17 c-6 -3 -6 -10 0 -17 z" fill={MARIGOLD} />
      <path d="M24 13 c2.5 3 2.5 6 0 8 c-2.5 -2 -2.5 -5 0 -8 z" fill={BUTTER} stroke="none" />
      <path d="M18 39 h12 l1.5 4 h-15 z" fill={PINK} />
      <path d="M6 27 h36 c-2 9 -9 13 -18 13 s-16 -4 -18 -13 z" fill={ORANGE} />
      <circle cx="17" cy="32" r="1.4" fill={PAPER} stroke="none" />
      <circle cx="24" cy="33.5" r="1.4" fill={PAPER} stroke="none" />
      <circle cx="31" cy="32" r="1.4" fill={PAPER} stroke="none" />
    </>
  ),
  ghuri: (
    <>
      <path d="M24 40 c-4 3 4 4 0 7" fill="none" />
      <path d="M24 4 L8 22 H24 Z" fill={PINK} />
      <path d="M24 4 L40 22 H24 Z" fill={MARIGOLD} />
      <path d="M8 22 L24 40 V22 Z" fill={TURQUOISE} />
      <path d="M40 22 L24 40 V22 Z" fill={LEAF} />
      <path d="M24 4 L40 22 L24 40 L8 22 Z M24 4 V40 M8 22 H40" fill="none" />
    </>
  ),
  marigold: (
    <>
      {Array.from({ length: 10 }, (_, i) => {
        const angle = (i / 10) * Math.PI * 2
        return <circle key={i} cx={24 + Math.cos(angle) * 12} cy={24 + Math.sin(angle) * 12} r="8" fill={ORANGE} />
      })}
      <circle cx="24" cy="24" r="11" fill={MARIGOLD} stroke="none" />
      <circle cx="24" cy="24" r="4.5" fill={PINK} />
    </>
  ),
  invitation: (
    <>
      <rect x="5" y="12" width="38" height="26" rx="3" fill={PAPER} />
      <path d="M6 14 l18 13 l18 -13" fill="none" />
      <path d="M24 32 c-6 -4 -8 -7 -6 -9.5 c1.6 -2 4.4 -1.4 6 1 c1.6 -2.4 4.4 -3 6 -1 c2 2.5 0 5.5 -6 9.5 z" fill={PINK} />
    </>
  ),
  tiffin: (
    <>
      <path d="M15 16 v-7 c0 -3 18 -3 18 0 v7" fill="none" strokeWidth="2.5" />
      <path d="M12 19 h-2.5 v18 h2.5 M36 19 h2.5 v18 h-2.5" fill="none" />
      <rect x="12" y="15" width="24" height="8" rx="2" fill={TURQUOISE} />
      <rect x="12" y="24" width="24" height="8" rx="2" fill={PINK} />
      <rect x="12" y="33" width="24" height="8" rx="2" fill={MARIGOLD} />
    </>
  ),
}

// Where each doodle floats: across (left, %), where it rests when nothing moves (top, %), its
// size (px), how long one trip up the page takes and how far into it it starts (s).
const FLOATERS = [
  ['handi', 6, 14, 46, 62, -4], ['cha', 18, 62, 38, 55, -31], ['shapla', 29, 30, 44, 70, -12],
  ['jilapi', 41, 78, 36, 58, -44], ['invitation', 52, 12, 40, 66, -23], ['ilish', 63, 52, 46, 60, -50],
  ['prodip', 74, 24, 40, 72, -8], ['roshogolla', 85, 70, 42, 64, -36], ['ghuri', 94, 38, 40, 57, -18],
  ['tiffin', 12, 86, 40, 68, -55], ['mango', 35, 6, 36, 61, -27], ['bananaLeaf', 58, 90, 44, 74, -62],
  ['pitha', 80, 8, 40, 59, -40], ['marigold', 47, 44, 34, 65, -14], ['cha', 70, 84, 34, 69, -58],
  ['shapla', 90, 92, 36, 63, -2], ['handi', 24, 46, 36, 71, -48],
]

// Falling marigold petals: across (%), size (px), one fall (s), start (s).
const PETALS = [
  [4, 16, 26, -3], [15, 13, 31, -18], [27, 15, 24, -14], [39, 12, 29, -23], [50, 16, 33, -5],
  [62, 13, 27, -11], [73, 15, 30, -20], [84, 12, 28, -7], [95, 14, 32, -25], [33, 11, 34, -29],
]
const PETAL_COLOURS = [MARIGOLD, ORANGE, PINK, MARIGOLD, BUTTER]

// The alpona: rings of petals and dots around a centre, drawn in one colour.
function Alpona({ className, colour }) {
  return (
    <svg viewBox="-100 -100 200 200" className={className} fill="none" stroke={colour} strokeWidth="1.6">
      <circle r="9" />
      <circle r="17" />
      {Array.from({ length: 8 }, (_, i) => <ellipse key={`a${i}`} cy="-33" rx="7.5" ry="15" transform={`rotate(${i * 45})`} />)}
      {Array.from({ length: 8 }, (_, i) => <circle key={`b${i}`} cy="-33" r="2.4" fill={colour} transform={`rotate(${i * 45 + 22.5})`} />)}
      <circle r="52" />
      {Array.from({ length: 28 }, (_, i) => <circle key={`c${i}`} cy="-57" r="1.8" fill={colour} transform={`rotate(${(i * 360) / 28})`} />)}
      <circle r="62" />
      {Array.from({ length: 16 }, (_, i) => (
        <path key={`d${i}`} d="M0 -63 C 9 -70, 7 -82, 0 -90 C -7 -82, -9 -70, 0 -63 Z" transform={`rotate(${i * 22.5})`} />
      ))}
      {Array.from({ length: 16 }, (_, i) => <circle key={`e${i}`} cy="-94" r="2.2" fill={colour} transform={`rotate(${i * 22.5 + 11.25})`} />)}
      <circle r="98" strokeDasharray="2 5" />
    </svg>
  )
}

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
        <Alpona className="alpona alpona-a" colour={PINK} />
        <Alpona className="alpona alpona-b" colour={ORANGE} />
      </div>

      <div className="backdrop-doodles">
        {FLOATERS.map(([name, left, top, size, duration, delay], i) => (
          <span
            key={i}
            className="doodle"
            style={{ left: `${left}%`, '--rest': `${top}%`, width: `calc(${size}px * var(--doodle-scale, 1))`, animationDuration: `${duration}s`, animationDelay: `${delay}s` }}
          >
            <svg
              viewBox="0 0 48 48"
              className="doodle-sway"
              stroke={INK}
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
              style={{ animationDuration: `${5 + (i % 4) * 1.5}s`, animationDelay: `${-i * 0.9}s` }}
            >
              {DOODLES[name]}
            </svg>
          </span>
        ))}
      </div>

      <div className="backdrop-petals">
        {PETALS.map(([left, size, duration, delay], i) => (
          <span key={i} className="petal" style={{ left: `${left}%`, width: size, height: size, animationDuration: `${duration}s`, animationDelay: `${delay}s` }}>
            <svg viewBox="0 0 20 20" className="petal-spin" style={{ animationDuration: `${6 + (i % 5) * 1.7}s`, animationDirection: i % 2 ? 'reverse' : 'normal' }}>
              <path d="M10 1 C 16 6, 16 14, 10 19 C 4 14, 4 6, 10 1 Z" fill={PETAL_COLOURS[i % PETAL_COLOURS.length]} />
            </svg>
          </span>
        ))}
      </div>
    </div>
  )
}
