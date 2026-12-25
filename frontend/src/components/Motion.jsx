import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { countdownParts, easeOutCubic, formatLike, prefersReducedMotion, splitNumber } from '../lib/motion.js'
import { useNow } from '../lib/useNow.js'

// The small moving parts of the interface. Each one does nothing extra for people who asked for
// less motion, and screen readers always get the final value, never the in-between numbers.
//
//   <AnimatedNumber value="৳4,68,000" />   counts up to the value (or from the old value to a new one)
//   <Countdown to={date} />                 days · hours · minutes · seconds, ticking
//   <Toast tone onClose>…</Toast>           a message that slides in at the bottom of the screen
//   <PageLoading width="page" />            grey shapes while a page loads, in place of "Loading…"
//   <Skeleton className="h-4 w-40" />       one grey shape

export function AnimatedNumber({ value, duration = 900 }) {
  const parts = splitNumber(value)
  const target = parts ? parts.number : null
  const still = prefersReducedMotion()
  const [shown, setShown] = useState(() => (target == null || still ? target : 0))
  const from = useRef(0)

  useEffect(() => {
    if (target == null || still) return undefined
    const start = performance.now()
    const begin = from.current
    let frame = requestAnimationFrame(function tick(time) {
      const t = Math.min(1, (time - start) / duration)
      const next = begin + (target - begin) * easeOutCubic(t)
      setShown(next)
      from.current = next
      if (t < 1) frame = requestAnimationFrame(tick)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, duration, still])

  if (!parts) return value
  return (
    <>
      <span aria-hidden="true" className="tabular-nums">{formatLike(parts, still ? target : shown ?? target)}</span>
      <span className="sr-only">{value}</span>
    </>
  )
}

// Ticks every second. `light` is for the brand-coloured tile (white text).
export function Countdown({ to, light = false }) {
  const now = useNow(1000)
  const left = countdownParts(to, now)
  if (left.past) return <p className="text-sm font-semibold">Happening now</p>
  const units = [
    ['days', left.days],
    ['hrs', left.hours],
    ['min', left.minutes],
    ['sec', left.seconds],
  ]
  return (
    <div role="timer" aria-label={`${left.days} days, ${left.hours} hours and ${left.minutes} minutes to go`} className="flex gap-2">
      {units.map(([label, n]) => (
        <div
          key={label}
          aria-hidden="true"
          className={`min-w-14 rounded-xl px-2.5 py-1.5 text-center ${light ? 'bg-white/12 ring-1 ring-white/15 backdrop-blur-sm' : 'bg-sand'}`}
        >
          <span key={n} className="countdown-digit block font-serif text-2xl leading-none font-bold tabular-nums">
            {String(n).padStart(2, '0')}
          </span>
          <span className={`text-[10px] font-semibold tracking-wider uppercase ${light ? 'text-brand-100' : 'text-gray-500'}`}>{label}</span>
        </div>
      ))}
    </div>
  )
}

// A message at the bottom of the screen, so it is seen wherever the page is scrolled to.
// Closes on its own after `hideAfter` ms (paused while the pointer is over it), or with the ×.
const TOAST_TONES = {
  success: { box: 'border-green-200', icon: 'bg-green-600', mark: '✓' },
  error: { box: 'border-red-200', icon: 'bg-red-600', mark: '!' },
  info: { box: 'border-brand-200', icon: 'bg-brand-700', mark: 'i' },
}

export function Toast({ children, tone = 'success', onClose, hideAfter = 7000 }) {
  const [paused, setPaused] = useState(false)
  useEffect(() => {
    if (paused || !hideAfter) return undefined
    const timer = setTimeout(onClose, hideAfter)
    return () => clearTimeout(timer)
  }, [paused, hideAfter, onClose, children])

  const style = TOAST_TONES[tone] || TOAST_TONES.success
  return createPortal(
    <div className="pointer-events-none fixed inset-x-0 bottom-24 z-50 flex justify-center px-4 md:bottom-6 md:justify-end md:px-6">
      <div
        role={tone === 'error' ? 'alert' : 'status'}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
        className={`toast pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-2xl border bg-white px-4 py-3.5 text-sm text-ink shadow-raised ${style.box}`}
      >
        <span aria-hidden="true" className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white ${style.icon}`}>
          {style.mark}
        </span>
        <div className="min-w-0 flex-1 pt-px">{children}</div>
        <button type="button" onClick={onClose} aria-label="Close message" className="-m-1 rounded-full p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700">
          <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="currentColor">
            <path d="M5.3 5.3a1 1 0 0 1 1.4 0L10 8.6l3.3-3.3a1 1 0 1 1 1.4 1.4L11.4 10l3.3 3.3a1 1 0 0 1-1.4 1.4L10 11.4l-3.3 3.3a1 1 0 0 1-1.4-1.4L8.6 10 5.3 6.7a1 1 0 0 1 0-1.4Z" />
          </svg>
        </button>
      </div>
    </div>,
    document.body,
  )
}

export function Skeleton({ className = '' }) {
  return <span aria-hidden="true" className={`skeleton block ${className}`} />
}

// Stands in for a whole page while it loads: a title, a line of text and a few cards.
export function PageLoading({ width = 'page' }) {
  return (
    <main className={width} aria-busy="true">
      <p className="sr-only" role="status">Loading…</p>
      <Skeleton className="h-3 w-28" />
      <Skeleton className="mt-4 h-9 w-2/3 max-w-md" />
      <Skeleton className="mt-3 h-4 w-full max-w-lg" />
      <div className="mt-8 grid gap-4 sm:grid-cols-3">
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
        <Skeleton className="h-24 rounded-2xl" />
      </div>
      <Skeleton className="mt-6 h-48 rounded-2xl" />
    </main>
  )
}

// Stands in for the rows of a list panel while they load.
export function RowsLoading({ rows = 3 }) {
  return (
    <div aria-busy="true" className="divide-y divide-gray-100">
      <p className="sr-only" role="status">Loading…</p>
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-4 px-5 py-4 sm:px-6">
          <Skeleton className="h-12 w-12 rounded-xl" />
          <div className="flex-1">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="mt-2 h-3 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  )
}
