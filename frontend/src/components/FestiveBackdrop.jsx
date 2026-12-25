import { useEffect, useRef } from 'react'
import { celebrate } from '../lib/confetti.js'
import { prefersReducedMotion } from '../lib/motion.js'
import { DOODLES } from './doodles.jsx'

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
const PINK = '#ec207a'
const MARIGOLD = '#ffa812'
const ORANGE = '#f08a00'
const BUTTER = '#ffe390'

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
