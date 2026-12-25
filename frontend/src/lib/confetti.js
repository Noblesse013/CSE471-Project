import { prefersReducedMotion } from './motion.js'

// A short burst of festive paper for a happy moment (an event published, a guest saying yes).
// Draws on one canvas over the page, ignores clicks, and removes itself after about two seconds.
// Does nothing for people who asked for less motion.
// The festival colours: pink, marigold, butter, turquoise, leaf and blush.
const COLOURS = ['#ec207a', '#ffa812', '#ffe390', '#00a9a6', '#2f9a45', '#ffc6dd']

export function celebrate({ x = 0.5, y = 0.35, count = 140 } = {}) {
  if (typeof document === 'undefined' || prefersReducedMotion()) return

  const canvas = document.createElement('canvas')
  canvas.setAttribute('aria-hidden', 'true')
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '60' })
  document.body.appendChild(canvas)
  const ratio = window.devicePixelRatio || 1
  const width = window.innerWidth
  const height = window.innerHeight
  canvas.width = width * ratio
  canvas.height = height * ratio
  const ctx = canvas.getContext('2d')
  if (!ctx) { canvas.remove(); return }
  ctx.scale(ratio, ratio)

  const originX = width * x
  const originY = height * y
  const pieces = Array.from({ length: count }, (_, i) => {
    const angle = Math.random() * Math.PI * 2
    const speed = 4 + Math.random() * 7
    return {
      x: originX,
      y: originY,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 4,
      size: 5 + Math.random() * 6,
      spin: Math.random() * Math.PI,
      spinSpeed: (Math.random() - 0.5) * 0.3,
      colour: COLOURS[i % COLOURS.length],
      round: i % 4 === 0,
    }
  })

  const start = performance.now()
  const duration = 2200
  function frame(time) {
    const elapsed = time - start
    ctx.clearRect(0, 0, width, height)
    ctx.globalAlpha = Math.max(0, 1 - elapsed / duration)
    for (const p of pieces) {
      p.vx *= 0.985
      p.vy = p.vy * 0.985 + 0.22
      p.x += p.vx
      p.y += p.vy
      p.spin += p.spinSpeed
      ctx.save()
      ctx.translate(p.x, p.y)
      ctx.rotate(p.spin)
      ctx.fillStyle = p.colour
      if (p.round) {
        ctx.beginPath()
        ctx.arc(0, 0, p.size / 2.4, 0, Math.PI * 2)
        ctx.fill()
      } else {
        ctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2)
      }
      ctx.restore()
    }
    if (elapsed < duration) requestAnimationFrame(frame)
    else canvas.remove()
  }
  requestAnimationFrame(frame)
}
