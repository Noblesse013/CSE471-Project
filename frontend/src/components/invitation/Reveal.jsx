import { useEffect, useRef, useState } from 'react'
import { Flower, Mandala, Sparkle } from './DesignArt.jsx'

// The opening of an invitation from the collection: the card waits under a cover (an envelope with
// a wax seal, carved doors, a curtain or a gift box, by design.reveal) until the guest taps it.
// Then the cover opens and the card shows. With reduced motion the cover just goes.
// onOpened runs when the guest opens it (for confetti or music). Remount it (a new key) to replay.

const OPEN_MS = 1300

export default function Reveal({ design, children, onOpened, className = '' }) {
  const [stage, setStage] = useState('closed') // closed → opening → open
  const timer = useRef(null)
  useEffect(() => () => clearTimeout(timer.current), [])

  function open() {
    if (stage !== 'closed') return
    const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    if (onOpened) onOpened()
    if (still) return setStage('open')
    setStage('opening')
    timer.current = setTimeout(() => setStage('open'), OPEN_MS)
  }

  const Cover = COVERS[design.reveal] || COVERS.seal
  return (
    <div className={`reveal relative ${className}`} data-stage={stage} data-reveal={design.reveal}>
      <div className="reveal-card">{children}</div>
      {stage !== 'open' && <Cover design={design} onOpen={open} opening={stage === 'opening'} />}
    </div>
  )
}

// The button every cover has: the whole cover opens it, and a label says so.
function OpenButton({ onOpen, opening, label, className = '' }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      disabled={opening}
      aria-label="Open the invitation"
      className={`reveal-tap absolute inset-0 z-10 flex items-end justify-center pb-[9%] focus-visible:outline-none ${className}`}
    >
      <span className="reveal-hint rounded-full border-2 border-ink bg-paper px-4 py-2 font-display text-sm text-ink shadow-[3px_3px_0_var(--color-ink)]">
        {label}
      </span>
    </button>
  )
}

function SealCover({ design, onOpen, opening }) {
  const c = design.colours
  return (
    <div className="reveal-cover reveal-seal absolute inset-0 overflow-hidden rounded-[18px] border-[3px]" style={{ borderColor: c.accent, background: c.bg }}>
      <svg aria-hidden="true" viewBox="0 0 400 500" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <path d="M0,500 L200,270 L400,500Z" fill={c.accent2} opacity="0.35" />
        <path d="M0,0 L200,270 L0,500Z M400,0 L200,270 L400,500Z" fill={c.accent} opacity="0.18" />
        <path d="M0,500 L200,270 L400,500 M0,0 L200,270 L400,0" fill="none" stroke={c.accent} strokeWidth="2" opacity="0.7" />
      </svg>
      <div className="reveal-flap absolute inset-x-0 top-0 h-[54%]">
        <svg aria-hidden="true" viewBox="0 0 400 270" preserveAspectRatio="none" className="h-full w-full">
          <path d="M0,0 H400 L200,270Z" fill={c.accent2} stroke={c.accent} strokeWidth="3" />
          <path d="M30,0 L200,228 L370,0" fill="none" stroke={c.bg} strokeOpacity="0.5" strokeWidth="2" strokeDasharray="4 6" />
        </svg>
      </div>
      <svg aria-hidden="true" viewBox="0 0 100 100" className="reveal-wax absolute top-[54%] left-1/2 w-[26%] -translate-x-1/2 -translate-y-1/2">
        <path d="M50,4 C62,6 70,2 78,10 C88,14 92,24 94,34 C98,44 96,56 92,66 C88,78 80,86 68,92 C58,98 44,98 32,94 C20,90 12,82 8,70 C2,58 4,44 8,32 C12,20 22,10 34,6 C40,4 44,2 50,4Z" fill="#a3122e" stroke="#5c0a14" strokeWidth="2" />
        <circle cx="50" cy="50" r="30" fill="none" stroke="#e86a6a" strokeWidth="2" strokeOpacity="0.7" />
        <Flower x={50} y={50} r={17} petal="#c8303f" middle="#ffd36b" />
      </svg>
      <OpenButton onOpen={onOpen} opening={opening} label="Tap the seal to open" />
    </div>
  )
}

function DoorsCover({ design, onOpen, opening }) {
  const c = design.colours
  const door = (side) => (
    <div className={`reveal-door reveal-door-${side} absolute inset-y-0 w-1/2 ${side === 'left' ? 'left-0' : 'right-0'}`} style={{ background: c.accent2 }}>
      <svg aria-hidden="true" viewBox="0 0 200 500" preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <rect x="14" y="14" width="172" height="472" rx="10" fill="none" stroke={c.bg} strokeOpacity="0.6" strokeWidth="3" />
        <rect x="28" y="28" width="144" height="200" rx="72" fill="none" stroke={c.bg} strokeOpacity="0.5" strokeWidth="2" />
        <rect x="28" y="250" width="144" height="220" rx="8" fill="none" stroke={c.bg} strokeOpacity="0.5" strokeWidth="2" />
      </svg>
      <svg aria-hidden="true" viewBox="0 0 200 500" className="absolute inset-0 h-full w-full">
        <Mandala cx={side === 'left' ? 200 : 0} cy={250} r={70} colour={c.bg} opacity={0.75} />
        <circle cx={side === 'left' ? 182 : 18} cy={300} r="9" fill="none" stroke={c.accent} strokeWidth="4" />
      </svg>
    </div>
  )
  return (
    <div className="reveal-cover reveal-doors absolute inset-0 overflow-hidden rounded-[18px] border-[3px]" style={{ borderColor: c.accent }}>
      {door('left')}
      {door('right')}
      <OpenButton onOpen={onOpen} opening={opening} label="Tap to open the doors" />
    </div>
  )
}

function CurtainCover({ design, onOpen, opening }) {
  const c = design.colours
  const pleats = `repeating-linear-gradient(90deg, ${c.accent2} 0 18px, color-mix(in srgb, ${c.accent2} 72%, #000) 18px 24px, ${c.accent2} 24px 34px)`
  return (
    <div className="reveal-cover reveal-curtain absolute inset-0 overflow-hidden rounded-[18px] border-[3px]" style={{ borderColor: c.accent }}>
      <div className="reveal-drape reveal-drape-left absolute inset-y-0 left-0 w-1/2" style={{ background: pleats }} />
      <div className="reveal-drape reveal-drape-right absolute inset-y-0 right-0 w-1/2" style={{ background: pleats }} />
      <svg aria-hidden="true" viewBox="0 0 400 60" preserveAspectRatio="xMidYMin meet" className="reveal-valance absolute inset-x-0 top-0 w-full">
        <rect width="400" height="22" fill={c.accent} />
        {Array.from({ length: 21 }, (_, i) => <Flower key={i} x={10 + i * 19} y={26} r={8} petal={i % 2 ? '#f08a00' : '#ffc21a'} middle="#fff3c4" />)}
      </svg>
      <OpenButton onOpen={onOpen} opening={opening} label="Tap to open the curtain" />
    </div>
  )
}

function BoxCover({ design, onOpen, opening }) {
  const c = design.colours
  return (
    <div className="reveal-cover reveal-box absolute inset-0 overflow-hidden rounded-[18px] border-[3px]" style={{ borderColor: c.accent, background: c.bg }}>
      <svg aria-hidden="true" viewBox="0 0 400 500" className="absolute inset-0 h-full w-full">
        {Array.from({ length: 14 }, (_, i) => <Sparkle key={i} x={(i * 89) % 400} y={(i * 137) % 500} r={i % 3 ? 5 : 9} colour={c.accent} opacity={0.45} />)}
      </svg>
      <svg aria-hidden="true" viewBox="0 0 200 200" className="reveal-gift absolute top-[42%] left-1/2 w-[58%] -translate-x-1/2 -translate-y-1/2 overflow-visible">
        <g className="reveal-gift-body">
          <rect x="30" y="80" width="140" height="110" rx="8" fill={c.accent} stroke="#3a144e" strokeWidth="4" />
          <rect x="88" y="80" width="24" height="110" fill={c.accent2} stroke="#3a144e" strokeWidth="3" />
        </g>
        <g className="reveal-gift-lid">
          <rect x="20" y="56" width="160" height="30" rx="6" fill={c.accent} stroke="#3a144e" strokeWidth="4" />
          <rect x="88" y="56" width="24" height="30" fill={c.accent2} stroke="#3a144e" strokeWidth="3" />
          <path d="M100,56 C80,20 50,30 64,50 C70,58 90,58 100,56 C110,58 130,58 136,50 C150,30 120,20 100,56Z" fill={c.accent2} stroke="#3a144e" strokeWidth="3.5" strokeLinejoin="round" />
        </g>
      </svg>
      <OpenButton onOpen={onOpen} opening={opening} label="Tap to open your gift" />
    </div>
  )
}

const COVERS = { seal: SealCover, doors: DoorsCover, curtain: CurtainCover, box: BoxCover }
