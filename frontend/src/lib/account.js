// The profile page's rules, the same as the server's (backend/utils/accounts.js), so the form can
// say what is wrong while typing. The server still checks everything.
export const USERNAME_MIN = 3
export const USERNAME_MAX = 30
const RESERVED = new Set([
  'admin', 'administrator', 'root', 'system', 'support', 'help', 'helpdesk', 'utshob', 'staff', 'moderator', 'official',
  'api', 'me', 'profile', 'settings', 'account', 'login', 'logout', 'register', 'null', 'undefined', 'anonymous',
])

// "@Demo.Host " -> "demo.host"
export const normalizeUsername = (value) => (typeof value === 'string' ? value.trim().replace(/^@/, '').toLowerCase() : '')

// Why a username can't be used, or null when it can.
export function usernameProblem(username) {
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) return `A username is ${USERNAME_MIN} to ${USERNAME_MAX} characters.`
  if (!/^[a-z0-9._]+$/.test(username)) return 'Use only English letters, numbers, dots (.) and underscores (_).'
  if (!/^[a-z0-9].*[a-z0-9]$/.test(username)) return 'Start and end with a letter or a number.'
  if (/[._]{2}/.test(username)) return 'No two dots or underscores in a row.'
  if (/^\d+$/.test(username)) return 'Use at least one letter.'
  if (RESERVED.has(username)) return 'That username is reserved. Try another.'
  return null
}

// Is this a phone number the server will take? ('' is fine: it clears the number.)
export function phoneProblem(value) {
  const raw = (value || '').trim()
  if (!raw) return null
  if (!/^\+?[0-9 ()-]+$/.test(raw)) return 'Enter a phone number like 01712-345678, or +44 20 7946 0958 with the country code.'
  const digits = raw.replace(/[^0-9]/g, '')
  const ok = raw.startsWith('+') ? digits.length >= 7 && digits.length <= 15 : /^(01|8801)[3-9]\d{8}$/.test(digits)
  return ok ? null : 'Enter a phone number like 01712-345678, or +44 20 7946 0958 with the country code.'
}

// "+8801712345678" -> "+880 1712-345678" for reading; other numbers stay as they are.
export function formatPhone(phone) {
  const match = /^\+880(1\d{3})(\d{6})$/.exec(phone || '')
  return match ? `+880 ${match[1]}-${match[2]}` : phone || ''
}

// "2026-01-14T…" -> "January 2026"
export function memberSince(date, locale = 'en-GB') {
  const d = date ? new Date(date) : null
  if (!d || Number.isNaN(d.getTime())) return ''
  return d.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone: 'Asia/Dhaka' })
}

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024
export const AVATAR_TYPES = ['image/jpeg', 'image/png', 'image/webp']
