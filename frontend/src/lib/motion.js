// Helpers for the small animations (numbers that count up, the next-event countdown).
// Pure functions, so node --test can check them without a browser.

// True when the person asked their system for less motion. Every animation checks this first.
export function prefersReducedMotion() {
  return typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

// Starts fast and settles gently, so a count-up feels quick but lands softly.
export function easeOutCubic(t) {
  return 1 - (1 - t) ** 3
}

// Splits a shown value into the number to animate and the text around it:
//   '৳4,68,000' -> { prefix: '৳', number: 468000, decimals: 0, grouping: 'en-IN', suffix: '' }
//   '12%'       -> { prefix: '', number: 12, decimals: 0, grouping: 'plain', suffix: '%' }
//   '9 of 10'   -> only the first number moves; ' of 10' stays as it is.
// Returns null for anything without a number ('Free', '–', a React element), which is shown as is.
export function splitNumber(value) {
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null
    return { prefix: '', number: value, decimals: decimalsOf(String(value)), grouping: 'plain', suffix: '' }
  }
  if (typeof value !== 'string') return null
  const match = /^([^\d-]*?)(-?\d[\d,]*(?:\.\d+)?)([\s\S]*)$/.exec(value)
  if (!match) return null
  const [, prefix, digits, suffix] = match
  const number = Number(digits.replace(/,/g, ''))
  if (!Number.isFinite(number)) return null
  return { prefix, number, decimals: decimalsOf(digits), grouping: groupingOf(digits), suffix }
}

// Writes `value` the way the original was written: same prefix, suffix, decimals and comma style.
export function formatLike(parts, value) {
  const fixed = Number(value.toFixed(parts.decimals))
  const text = fixed.toLocaleString(parts.grouping === 'en-IN' ? 'en-IN' : 'en-US', {
    minimumFractionDigits: parts.decimals,
    maximumFractionDigits: parts.decimals,
    useGrouping: parts.grouping !== 'plain',
  })
  return `${parts.prefix}${text}${parts.suffix}`
}

function decimalsOf(digits) {
  const dot = digits.indexOf('.')
  return dot === -1 ? 0 : digits.length - dot - 1
}

// 8,00,000 is the Bangladeshi/Indian style (groups of two after the first three); 800,000 is not.
function groupingOf(digits) {
  const whole = digits.replace(/^-/, '').split('.')[0]
  if (!whole.includes(',')) return 'plain'
  const groups = whole.split(',')
  return groups.slice(1, -1).some((group) => group.length === 2) ? 'en-IN' : 'en-US'
}

// Time left until `target`, split for the countdown tiles. `past` once the moment has come.
export function countdownParts(target, now = Date.now()) {
  const ms = new Date(target).getTime() - now
  if (!Number.isFinite(ms) || ms <= 0) return { past: true, days: 0, hours: 0, minutes: 0, seconds: 0 }
  const totalSeconds = Math.floor(ms / 1000)
  return {
    past: false,
    days: Math.floor(totalSeconds / 86400),
    hours: Math.floor((totalSeconds % 86400) / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: totalSeconds % 60,
  }
}
