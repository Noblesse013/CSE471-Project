import { Lantern, Kite } from './Stickers.jsx'

// What moves in an event's banner, by its theme's `decor` (lib/eventThemes.js): falling petals,
// leaves or confetti, rising balloons, twinkling sparkles or stars, swinging lanterns, drifting
// kites. Decoration only: hidden from screen readers, never in the way of a click. With
// "reduce motion" on, the falling and rising pieces are hidden; the others stay, still.
//
//   <ThemeDecor theme={eventTheme(event)} />   inside a position: relative, overflow: hidden box

// The same "random" numbers on every render, so pieces don't jump about when the page updates.
const rand = (i, k) => {
  const x = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453
  return x - Math.floor(x)
}
const pick = (list, i) => list[i % list.length]

function Petal({ colour }) {
  return (
    <svg viewBox="0 0 20 28" className="block h-full w-full">
      <path d="M10 1 C 19 9, 17 22, 10 27 C 3 22, 1 9, 10 1 Z" fill={colour} stroke="rgb(58 20 78 / 0.35)" strokeWidth="1" />
    </svg>
  )
}
function LeafBit({ colour }) {
  return (
    <svg viewBox="0 0 20 30" className="block h-full w-full">
      <path d="M10 1 C 20 10, 18 22, 10 29 C 2 22, 0 10, 10 1 Z" fill={colour} />
      <path d="M10 4 V 27" stroke="rgb(255 255 255 / 0.6)" strokeWidth="1.2" />
    </svg>
  )
}
function Star({ colour }) {
  return (
    <svg viewBox="0 0 20 20" className="block h-full w-full">
      <path d="M10 0 C 11 7, 13 9, 20 10 C 13 11, 11 13, 10 20 C 9 13, 7 11, 0 10 C 7 9, 9 7, 10 0 Z" fill={colour} stroke="rgb(58 20 78 / 0.4)" strokeWidth="0.8" />
    </svg>
  )
}
function Balloon({ colour }) {
  return (
    <svg viewBox="0 0 24 46" className="block h-full w-full">
      <path d="M12 30 C 9 36, 15 40, 12 46" fill="none" stroke="rgb(58 20 78 / 0.55)" strokeWidth="1" />
      <ellipse cx="12" cy="14" rx="10" ry="13" fill={colour} stroke="rgb(58 20 78 / 0.6)" strokeWidth="1.2" />
      <path d="M10 28 l2 -2 l2 2 z" fill={colour} />
      <ellipse cx="8" cy="9" rx="2.2" ry="4" fill="#fff" opacity="0.5" transform="rotate(-20 8 9)" />
    </svg>
  )
}

// Falling pieces: petals, leaves, confetti.
function Falling({ count, colours, shape, size, slow }) {
  return Array.from({ length: count }, (_, i) => {
    const s = size[0] + rand(i, 1) * (size[1] - size[0])
    const style = {
      left: `${(i / count) * 100 + rand(i, 2) * (100 / count)}%`,
      width: `${s}px`,
      height: shape === 'confetti' ? `${s * 0.45}px` : `${s * 1.4}px`,
      animationDuration: `${(slow ? 11 : 7) + rand(i, 3) * 6}s`,
      animationDelay: `${-rand(i, 4) * 12}s`,
      '--turn': `${rand(i, 5) > 0.5 ? 1 : -1}`,
    }
    const colour = pick(colours, i)
    return (
      <span key={i} className="decor-piece decor-fall decor-moving" style={style}>
        {shape === 'petal' && <Petal colour={colour} />}
        {shape === 'leaf' && <LeafBit colour={colour} />}
        {shape === 'confetti' && <span className="block h-full w-full rounded-[2px]" style={{ background: colour }} />}
      </span>
    )
  })
}

function Rising({ count, colours }) {
  return Array.from({ length: count }, (_, i) => {
    const s = 22 + rand(i, 1) * 16
    const style = {
      left: `${5 + (i / count) * 90}%`,
      width: `${s}px`,
      height: `${s * 1.9}px`,
      animationDuration: `${12 + rand(i, 3) * 8}s`,
      animationDelay: `${-rand(i, 4) * 18}s`,
    }
    return <span key={i} className="decor-piece decor-rise decor-moving" style={style}><Balloon colour={pick(colours, i)} /></span>
  })
}

function Twinkling({ count, colours }) {
  return Array.from({ length: count }, (_, i) => {
    const s = 8 + rand(i, 1) * 14
    const style = {
      left: `${rand(i, 2) * 96}%`,
      top: `${4 + rand(i, 3) * 80}%`,
      width: `${s}px`,
      height: `${s}px`,
      animationDuration: `${1.8 + rand(i, 5) * 2.4}s`,
      animationDelay: `${-rand(i, 4) * 3}s`,
    }
    return <span key={i} className="decor-piece decor-twinkle" style={style}><Star colour={pick(colours, i)} /></span>
  })
}

function Lanterns({ colours }) {
  const spots = [6, 22, 47, 64, 88]
  return spots.map((left, i) => (
    <span
      key={left}
      className="decor-piece decor-swing"
      style={{ left: `${left}%`, top: '-8px', width: `${26 + (i % 2) * 8}px`, animationDelay: `${-i * 0.9}s`, animationDuration: `${3.6 + (i % 3) * 0.8}s`, '--hang': `${10 + (i % 3) * 22}px` }}
    >
      <span className="block" style={{ height: 'var(--hang)', width: '2px', margin: '0 auto', background: 'rgb(58 20 78 / 0.55)' }} />
      <Lantern colour={pick(colours, i)} className="block h-auto w-full" />
    </span>
  ))
}

function Kites() {
  const spots = [[8, 18], [58, 8], [80, 46]]
  return spots.map(([left, top], i) => (
    <span key={left} className="decor-piece decor-drift decor-moving" style={{ left: `${left}%`, top: `${top}%`, width: `${34 + i * 8}px`, animationDelay: `${-i * 2.2}s` }}>
      <Kite className="block h-auto w-full" />
    </span>
  ))
}

export default function ThemeDecor({ theme }) {
  if (!theme || theme.decor === 'none') return null
  const colours = theme.colours.length ? theme.colours : [theme.type]
  return (
    <div aria-hidden="true" className="theme-decor" data-decor={theme.decor}>
      {theme.decor === 'petals' && <Falling count={14} colours={colours} shape="petal" size={[10, 18]} />}
      {theme.decor === 'leaves' && <Falling count={11} colours={colours} shape="leaf" size={[12, 20]} slow />}
      {theme.decor === 'confetti' && <Falling count={22} colours={colours} shape="confetti" size={[8, 14]} />}
      {theme.decor === 'balloons' && <Rising count={8} colours={colours} />}
      {theme.decor === 'sparkles' && <Twinkling count={16} colours={colours} />}
      {theme.decor === 'stars' && <Twinkling count={20} colours={colours} />}
      {theme.decor === 'lanterns' && <><Lanterns colours={colours} /><Twinkling count={8} colours={['#ffc23d']} /></>}
      {theme.decor === 'kites' && <Kites />}
    </div>
  )
}
