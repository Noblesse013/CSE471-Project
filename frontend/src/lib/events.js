// Event lists and formatting. The values must match backend/models/Event.js.
import { DESIGNS } from './invitationDesigns.js'

export const EVENT_TYPES = [
  { value: 'wedding', label: 'Wedding' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'corporate', label: 'Corporate / office' },
  { value: 'religious', label: 'Religious' },
  { value: 'community', label: 'Community' },
  { value: 'other', label: 'Other' },
]
export const EVENT_TYPE_LABELS = Object.fromEntries(EVENT_TYPES.map((t) => [t.value, t.label]))

// "Shapla Convention Hall, Mirpur 1, Dhaka": the division is added only when the venue doesn't
// already end with it (so it never reads "Dhaka, Dhaka").
export function placeOf(event) {
  const venue = String(event.venue || '').trim()
  const division = String(event.division || '').trim()
  if (!division || venue.toLowerCase().endsWith(division.toLowerCase())) return venue
  return venue ? `${venue}, ${division}` : division
}

// Each kind of event has its own colours, so a host can tell their events apart at a glance:
// `type` is the strong colour (a ticket's stub, a title's shadow), `soft` the light one behind
// ink text, and `sticker` names the picture from components/Stickers.jsx.
export const EVENT_TYPE_THEMES = {
  wedding: { type: '#ec207a', soft: '#ffc6dd', sticker: 'marigold' },
  birthday: { type: '#ffa812', soft: '#ffe390', sticker: 'balloons' },
  corporate: { type: '#00a9a6', soft: '#9be6e0', sticker: 'sparkle' },
  religious: { type: '#2f9a45', soft: '#c4e8ab', sticker: 'lantern' },
  community: { type: '#007d7b', soft: '#ffd05a', sticker: 'kite' },
  other: { type: '#c0105e', soft: '#f8ecd3', sticker: 'sparkle' },
}
export const themeFor = (eventType) => EVENT_TYPE_THEMES[eventType] || EVENT_TYPE_THEMES.other
// The theme as CSS variables, for style={…} on a banner or a ticket.
export const themeStyle = (eventType) => {
  const theme = themeFor(eventType)
  return { '--type': theme.type, '--type-soft': theme.soft }
}

export const DIVISIONS = ['Dhaka', 'Chattogram', 'Rajshahi', 'Khulna', 'Barishal', 'Sylhet', 'Rangpur', 'Mymensingh']

export const STATUS_STYLES = {
  draft: { label: 'Draft', className: 'bg-paper text-ink' },
  published: { label: 'Published', className: 'bg-leaf-light text-ink' },
  completed: { label: 'Completed', className: 'bg-turquoise-light text-ink' },
  cancelled: { label: 'Cancelled', className: 'bg-red-100 text-red-800' },
}

// Completed and cancelled events can't be edited or deleted.
export const LOCKED_STATUSES = ['completed', 'cancelled']

export const MAX_GUESTS = 5000
export const MAX_ORGANIZERS = 10

// All event times are Dhaka time (UTC+6, Bangladesh has no daylight saving), whatever the
// computer's own time zone is.
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000

export function formatDhaka(date, options = { dateStyle: 'full', timeStyle: 'short' }) {
  return new Date(date).toLocaleString('en-GB', { timeZone: 'Asia/Dhaka', ...options })
}

// A date from the API -> the "2026-12-20T18:00" text a datetime-local input shows, in Dhaka time.
export function toDhakaInput(date) {
  return new Date(new Date(date).getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 16)
}

// What a datetime-local input holds ("2026-12-20T18:00") -> an exact moment in Dhaka time for the API.
export function fromDhakaInput(value) {
  return `${value}:00+06:00`
}

// 250000 -> "৳2,50,000" (lakh grouping, as used in Bangladesh)
export function formatTaka(amount) {
  return `৳${Number(amount).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`
}

// What the event form holds (all text, as inputs give it) for an event from the API, or for a new one.
export function eventFormValues(event, { organizerName = '' } = {}) {
  if (!event) {
    return {
      title: '', eventType: '', eventDate: '', division: '', venue: '',
      guestCount: '', budget: '', organizers: [organizerName],
      dietaryTags: [], customDietaryTags: [], theme: '',
    }
  }
  return {
    title: event.title,
    eventType: event.eventType,
    eventDate: toDhakaInput(event.eventDate),
    division: event.division,
    venue: event.venue,
    guestCount: String(event.guestCount),
    budget: String(event.budget),
    organizers: [...event.organizers],
    dietaryTags: [...(event.dietaryTags || [])],
    customDietaryTags: [...(event.customDietaryTags || [])],
    theme: event.theme || '',
  }
}

// ---------- Menu and budget (#10). Must match backend/models/Event.js and quantityFor() ----------

export const MENU_CATEGORIES = [
  { value: 'main', label: 'Main' },
  { value: 'side', label: 'Side' },
  { value: 'dessert', label: 'Dessert' },
  { value: 'drink', label: 'Drink' },
  { value: 'snack', label: 'Snack' },
]
export const MENU_CATEGORY_LABELS = Object.fromEntries(MENU_CATEGORIES.map((c) => [c.value, c.label]))
export const MAX_MENU_ITEMS = 30
export const MAX_UNIT_PRICE = 100000000

// At most 10 kg, 10 litres or 10 items per guest; g and ml are counted in thousands (10,000 g).
export function maxPortionPerGuest(unit) {
  return unit === 'g' || unit === 'ml' ? 10000 : 10
}

// How much to prepare for `headcount` guests, rounded up the way the server does it:
// tenths for units that take decimals (kg, litre, …), whole numbers for counted ones (plate, piece, …).
export function plannedQuantityFor(portionPerGuest, headcount, continuous) {
  const raw = Number((portionPerGuest * headcount).toFixed(6))
  return continuous ? Math.ceil(raw * 10) / 10 : Math.ceil(raw)
}

// Taka with paisa kept to two places.
export function roundMoney(amount) {
  return Math.round(amount * 100) / 100
}

// ---------- Invitation (#12). Must match backend/models/Event.js and renderInvitation() ----------

export const INVITATION_TEMPLATES = [
  { value: 'classic', label: 'Classic', description: 'Centered, elegant serif text with a gold border' },
  { value: 'floral', label: 'Floral', description: 'Soft rose colours with a flower trim' },
  { value: 'modern', label: 'Modern', description: 'Bold heading on a dark band' },
  { value: 'minimal', label: 'Minimal', description: 'Plain and simple' },
  // The illustrated collection (lib/invitationDesigns.js), so its names show wherever a template does.
  ...DESIGNS.map(({ value, label, description }) => ({ value, label, description })),
]

// Colours and fonts on top of the template (#74). Must match backend/utils/invitationDesign.js: the
// same ids and colours (src/lib/events.test.js checks both, and that every palette's text keeps a
// contrast of at least 4.5:1). Only these ids are stored; the card draws the colours from this list.
export const INVITATION_PALETTES = [
  { value: 'gold', label: 'Gold', background: '#FFFBEB', heading: '#78350F', text: '#1F2937', accent: '#92400E' },
  { value: 'rose', label: 'Rose', background: '#FFF1F2', heading: '#9F1239', text: '#1F2937', accent: '#9F1239' },
  { value: 'emerald', label: 'Emerald', background: '#ECFDF5', heading: '#065F46', text: '#1F2937', accent: '#047857' },
  { value: 'royal', label: 'Royal', background: '#EEF2FF', heading: '#3730A3', text: '#1F2937', accent: '#4338CA' },
  { value: 'mehndi', label: 'Mehndi', background: '#F7FEE7', heading: '#365314', text: '#1F2937', accent: '#3F6212' },
  { value: 'sky', label: 'Sky', background: '#F0F9FF', heading: '#075985', text: '#1F2937', accent: '#0369A1' },
  { value: 'plum', label: 'Plum', background: '#FAF5FF', heading: '#6B21A8', text: '#1F2937', accent: '#7E22CE' },
  { value: 'midnight', label: 'Midnight', background: '#111827', heading: '#FDE68A', text: '#F9FAFB', accent: '#FCD34D' },
  { value: 'slate', label: 'Slate', background: '#FFFFFF', heading: '#111827', text: '#374151', accent: '#4B5563' },
]

// Fonts already on people's devices, so nothing is downloaded.
export const INVITATION_FONTS = [
  { value: 'serif', label: 'Classic serif', family: "Georgia, 'Times New Roman', serif" },
  { value: 'sans', label: 'Clean sans-serif', family: "system-ui, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif" },
  { value: 'elegant', label: 'Elegant serif', family: "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif" },
  { value: 'rounded', label: 'Friendly rounded', family: "'Trebuchet MS', 'Segoe UI', Verdana, sans-serif" },
]

export const findPalette = (value) => INVITATION_PALETTES.find((p) => p.value === value) || null
export const findFont = (value) => INVITATION_FONTS.find((f) => f.value === value) || null

// WCAG 2 contrast ratio of two #RRGGBB colours (4.5 or more keeps normal text readable).
export function contrastRatio(a, b) {
  const luminance = (hex) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
      .map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r + 0.7152 * g + 0.0722 * b
  }
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

// What {guest}, {title}, … in the message turn into.
export const PLACEHOLDERS = [
  { key: 'guest', label: "Guest's name" },
  { key: 'title', label: 'Event title' },
  { key: 'date', label: 'Date and time' },
  { key: 'venue', label: 'Venue' },
  { key: 'deadline', label: 'RSVP deadline' },
]

export const INVITATION_MESSAGE_MIN = 10
export const INVITATION_MESSAGE_MAX = 1000

// Placeholders in a message that aren't on the list (the server refuses those).
export function unknownPlaceholders(message) {
  const known = PLACEHOLDERS.map((p) => p.key)
  return [...new Set([...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((key) => !known.includes(key)))]
}

// The message as guests will read it, the way the server fills it in.
export function renderInvitationMessage(message, { guest = 'Guest', title, eventDate, venue, rsvpDeadline }) {
  const values = {
    guest,
    title,
    date: eventDate ? formatDhaka(eventDate) : '',
    venue,
    deadline: rsvpDeadline ? formatDhaka(rsvpDeadline) : '',
  }
  return message.replace(/\{(\w+)\}/g, (match, key) => (key in values ? values[key] : match))
}
