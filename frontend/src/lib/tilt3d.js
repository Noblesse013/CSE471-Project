import { prefersReducedMotion } from './motion.js'

// Cards marked .tilt-3d lean a little towards the mouse, with a soft light where it points
// (the look is in index.css). One listener for the whole page, so cards that appear later
// work too. Only for a mouse: touch and pen scroll the page as usual. Nothing at all for people
// who asked for less motion.
const MAX_TILT = 7 // degrees

export function installTilt3d() {
  if (typeof document === 'undefined' || document.documentElement.dataset.tilt3d) return
  document.documentElement.dataset.tilt3d = 'on'

  let current = null
  let frame = 0
  let last = null

  function release() {
    if (!current) return
    current.classList.remove('is-tilting')
    current.style.removeProperty('--rx')
    current.style.removeProperty('--ry')
    current = null
  }

  function paint() {
    frame = 0
    if (!last || !current) return
    const box = current.getBoundingClientRect()
    const x = Math.min(Math.max((last.clientX - box.left) / box.width, 0), 1)
    const y = Math.min(Math.max((last.clientY - box.top) / box.height, 0), 1)
    current.style.setProperty('--ry', `${((x - 0.5) * 2 * MAX_TILT).toFixed(2)}deg`)
    current.style.setProperty('--rx', `${((0.5 - y) * 2 * MAX_TILT).toFixed(2)}deg`)
    current.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`)
    current.style.setProperty('--my', `${(y * 100).toFixed(1)}%`)
  }

  document.addEventListener('pointermove', (event) => {
    if (event.pointerType !== 'mouse' || prefersReducedMotion()) return
    const card = event.target instanceof Element ? event.target.closest('.tilt-3d') : null
    if (card !== current) {
      release()
      if (!card) return
      current = card
      card.classList.add('is-tilting')
    }
    last = event
    if (!frame) frame = requestAnimationFrame(paint)
  }, { passive: true })

  document.addEventListener('pointerleave', release)
  window.addEventListener('blur', release)
}
