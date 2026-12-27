// The invitation design collection: illustrated cards for each kind of celebration, each with its
// own opening (a wax seal, carved doors, a curtain or a gift box) that plays when a guest opens the
// invitation. All the art is drawn in code (components/invitation/), made for this app.
//
// The ids are invitation templates, so they must match INVITATION_TEMPLATES in
// backend/models/Event.js (and the AI descriptions in backend/utils/aiDesign.js). A design has its
// own colours and lettering, so the palette and font choices (#74) only change the simple
// templates (classic, floral, modern, minimal).
//
// colours: bg is the card, ink the text, accent the date line and ornaments, accent2 a second
// ornament colour. ink and accent keep a contrast of at least 4.5:1 with bg (invitationDesigns.test.js).
// tallFoot: the bottom art is tall, so the words leave more room under them.

export const OCCASIONS = [
  { value: 'all', label: 'All designs' },
  { value: 'wedding', label: 'Wedding' },
  { value: 'birthday', label: 'Birthday' },
  { value: 'anniversary', label: 'Anniversary' },
  { value: 'religious', label: 'Eid & religious' },
  { value: 'community', label: 'Festivals' },
  { value: 'corporate', label: 'Corporate' },
  { value: 'simple', label: 'Simple' },
]

export const REVEALS = {
  seal: 'Opens from an envelope with a wax seal',
  doors: 'Two carved doors swing open',
  curtain: 'A marigold curtain parts',
  box: 'A gift box lid pops off',
}

export const DESIGNS = [
  {
    value: 'royal_red', label: 'Lal Benarasi', bangla: 'শুভ বিবাহ', occasion: 'wedding', reveal: 'seal', motif: 'garland',
    description: 'Deep wedding red with marigold garlands and gold mandalas',
    colours: { bg: '#7a0f1f', ink: '#fff4dc', accent: '#ffd36b', accent2: '#f08a00' }, font: 'elegant',
  },
  {
    value: 'gaye_holud', label: 'Gaye Holud', bangla: 'গায়ে হলুদ', occasion: 'wedding', reveal: 'curtain', motif: 'holud',
    description: 'Turmeric yellow with marigold strings and banana leaves',
    colours: { bg: '#ffd84a', ink: '#3b1d00', accent: '#14571f', accent2: '#f08a00' }, font: 'rounded',
  },
  {
    value: 'alpona_white', label: 'Alpona', bangla: 'সাদর আমন্ত্রণ', occasion: 'wedding', reveal: 'doors', motif: 'alpona',
    description: 'Clean white with a red alpona, for a bou-bhat or walima',
    colours: { bg: '#fffaf0', ink: '#4a0a12', accent: '#b3122e', accent2: '#e8a317' }, font: 'elegant',
  },
  {
    value: 'mehndi_night', label: 'Mehndi Night', bangla: 'মেহেদি সন্ধ্যা', occasion: 'wedding', reveal: 'seal', motif: 'mehndi',
    description: 'Deep henna green with paisleys and little oil lamps',
    colours: { bg: '#1e4d2b', ink: '#fdf6e3', accent: '#f5c542', accent2: '#e86a17' }, font: 'elegant',
  },
  {
    value: 'balloon_party', label: 'Balloon Party', bangla: 'শুভ জন্মদিন', occasion: 'birthday', reveal: 'box', motif: 'balloons',
    description: 'Butter yellow with balloons, bunting and confetti',
    colours: { bg: '#fff3c4', ink: '#3a144e', accent: '#b0105a', accent2: '#00a9a6' }, font: 'display',
  },
  {
    value: 'cake_candles', label: 'Cake & Candles', bangla: 'শুভ জন্মদিন', occasion: 'birthday', reveal: 'curtain', motif: 'cake',
    description: 'Soft pink with a layered cake, candles and sprinkles',
    colours: { bg: '#ffe1ec', ink: '#3a144e', accent: '#006b67', accent2: '#ec207a' }, font: 'display', tallFoot: true,
  },
  {
    value: 'rose_years', label: 'Years Together', bangla: 'শুভ বিবাহবার্ষিকী', occasion: 'anniversary', reveal: 'box', motif: 'roses',
    description: 'Rose blush with a bouquet and two rings',
    colours: { bg: '#fbeff0', ink: '#4a1022', accent: '#a3123a', accent2: '#2f7a3a' }, font: 'elegant',
  },
  {
    value: 'eid_lanterns', label: 'Lantern Night', bangla: 'সাদর আমন্ত্রণ', occasion: 'religious', reveal: 'doors', motif: 'lanterns',
    description: 'Night blue with a crescent moon, lanterns and an arch, for Eid or iftar',
    colours: { bg: '#10204a', ink: '#f8f1df', accent: '#f2c14e', accent2: '#e86a8f' }, font: 'elegant',
  },
  {
    value: 'boishakh', label: 'Boishakhi Mela', bangla: 'শুভ নববর্ষ', occasion: 'community', reveal: 'curtain', motif: 'boishakh',
    description: 'White and red like a festival sari, with a sun, kites and mango leaves',
    colours: { bg: '#fffdf5', ink: '#5c0a0a', accent: '#c8101b', accent2: '#2f9a45' }, font: 'rounded',
  },
  {
    value: 'pitha_winter', label: 'Pitha Utsob', bangla: 'পিঠা উৎসব', occasion: 'community', reveal: 'seal', motif: 'pitha',
    description: 'Warm winter cream with mustard flowers, date palms and pitha',
    colours: { bg: '#fff0d6', ink: '#4a2300', accent: '#9c4a00', accent2: '#f2b705' }, font: 'rounded', tallFoot: true,
  },
  {
    value: 'gala_night', label: 'Gala Night', bangla: 'সাদর আমন্ত্রণ', occasion: 'corporate', reveal: 'seal', motif: 'deco',
    description: 'Midnight with gold art-deco fans and fine lines',
    colours: { bg: '#18142b', ink: '#f5f0ff', accent: '#e7c46b', accent2: '#8f7ad8' }, font: 'elegant',
  },
]

// The simple templates (#12), kept for hosts who want a plain card with their own colours and font.
export const SIMPLE_TEMPLATES = ['classic', 'floral', 'modern', 'minimal']

export const findDesign = (value) => DESIGNS.find((design) => design.value === value) || null

// Which tab a kind of event starts on in the gallery.
const OCCASION_FOR_TYPE = { wedding: 'wedding', birthday: 'birthday', religious: 'religious', community: 'community', corporate: 'corporate' }
export const occasionFor = (eventType) => OCCASION_FOR_TYPE[eventType] || 'all'

// The designs on one tab of the gallery ('simple' is the plain templates, so it lists none here).
export function designsFor(occasion) {
  if (occasion === 'all') return DESIGNS
  return DESIGNS.filter((design) => design.occasion === occasion)
}

// The card's lettering for a design's font choice.
export const DESIGN_FONTS = {
  elegant: "'Palatino Linotype', Palatino, 'Book Antiqua', Georgia, serif",
  rounded: "'Baloo Da 2', 'Trebuchet MS', sans-serif",
  display: "Bungee, 'Baloo Da 2', sans-serif",
}

// ---------- Adding the event to a calendar, and finding the venue ----------

const HOURS = 3 // events have a start time only, so calendars get a three-hour slot

const stamp = (date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')

export function googleCalendarLink({ title, eventDate, venue, division }) {
  const start = new Date(eventDate)
  const end = new Date(start.getTime() + HOURS * 60 * 60 * 1000)
  const params = new URLSearchParams({
    action: 'TEMPLATE',
    text: title,
    dates: `${stamp(start)}/${stamp(end)}`,
    location: [venue, division].filter(Boolean).join(', '),
  })
  return `https://calendar.google.com/calendar/render?${params}`
}

// An .ics file for Apple, Outlook and phone calendars.
export function calendarFile({ title, eventDate, venue, division }, now = new Date()) {
  const start = new Date(eventDate)
  const end = new Date(start.getTime() + HOURS * 60 * 60 * 1000)
  const clean = (text) => String(text || '').replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\r?\n/g, ' ')
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Utshob//Invitation//EN', 'BEGIN:VEVENT',
    `UID:${stamp(start)}-${clean(title).replace(/\W+/g, '').slice(0, 24)}@utshob`,
    `DTSTAMP:${stamp(now)}`, `DTSTART:${stamp(start)}`, `DTEND:${stamp(end)}`,
    `SUMMARY:${clean(title)}`, `LOCATION:${clean([venue, division].filter(Boolean).join(', '))}`,
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n')
}

export function mapLink({ venue, division }) {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([venue, division].filter(Boolean).join(', '))}`
}
