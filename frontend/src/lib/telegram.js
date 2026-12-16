import { api } from './api.js'

// Telegram linking (#86). The backend routes are in backend/routes/api/telegramRoutes.js.
//   status:   { linked, reminders, canUseReminders, linkedAt, botUsername }
//   linkCode: { code, expiresAt, botUsername, startUrl }

export async function getTelegramStatus() {
  const { data } = await api('/api/telegram/status')
  return data
}

export async function createLinkCode() {
  const { data } = await api('/api/telegram/link-code', { method: 'POST' })
  return data
}

export async function unlinkTelegram() {
  const { data } = await api('/api/telegram/unlink', { method: 'POST' })
  return data
}

export async function setTelegramReminders(enabled) {
  const { data } = await api('/api/telegram/reminders', { method: 'PATCH', body: { enabled } })
  return data
}

// How long a link code has left, e.g. "14 min" or "under a minute". null once it has expired.
export function timeLeft(expiresAt, now = Date.now()) {
  const ms = new Date(expiresAt).getTime() - now
  if (!(ms > 0)) return null
  const minutes = Math.floor(ms / 60000)
  return minutes < 1 ? 'under a minute' : `${minutes} min`
}

// The kinds of Telegram message each role gets (#87), for the "What you'll get" panel.
const ASSIGNMENT = { title: 'New assignments', text: 'When a pickup is assigned or reassigned.' }
const REMINDER = { title: 'Pickup reminders', text: 'Before the pickup window starts.' }
const DELAY = { title: 'Delays', text: 'When a collector reports a delay, with the new arrival time.' }
const CANCELLED = { title: 'Cancellations', text: 'When a pickup is cancelled, with the reason.' }

export const MESSAGE_TYPES = {
  coordinator: [ASSIGNMENT, REMINDER, DELAY, CANCELLED],
  collector: [
    { title: 'New assignments', text: 'When a coordinator assigns you a pickup.' },
    REMINDER,
    CANCELLED,
  ],
  donor: [
    { title: 'Collector assigned', text: 'When a collector is assigned to pick up your food.' },
    DELAY,
    CANCELLED,
  ],
}

export function messageTypesFor(role) {
  return MESSAGE_TYPES[role] || [REMINDER, DELAY, CANCELLED]
}
