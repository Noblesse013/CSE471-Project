// How an event's pages look. The host picks one (event.theme); until they do, the event gets the
// theme that suits its type. Must list the same keys as EVENT_THEMES in backend/models/Event.js.
//
//   type    the strong colour: the title's shadow, a ticket's stub, the ring, underlines
//   soft    the light colour behind ink text: the banner, the date block
//   wash    a very light tint for the page behind the cards
//   sticker the picture in the banner (components/Stickers.jsx, TypeSticker)
//   decor   what moves in the banner (components/ThemeDecor.jsx): petals, leaves, sparkles,
//           stars, lanterns, kites, balloons, confetti, or none
//   colours the decorations' own colours
export const EVENT_THEMES = [
  { value: 'wedding', label: 'Wedding', blurb: 'Red and gold, falling rose petals', type: '#c8102e', soft: '#ffd3c4', wash: '#fff2ec', sticker: 'marigold', decor: 'petals', colours: ['#c8102e', '#ff6a3d', '#ffa812'] },
  { value: 'holud', label: 'Gaye Holud', blurb: 'Turmeric yellow and marigolds', type: '#d97a00', soft: '#ffe46b', wash: '#fffbe0', sticker: 'marigold', decor: 'petals', colours: ['#ffa812', '#f08a00', '#ffd05a'] },
  { value: 'mehendi', label: 'Mehendi', blurb: 'Henna green, drifting leaves', type: '#3f7d1c', soft: '#d3ebb2', wash: '#f4faea', sticker: 'leaf', decor: 'leaves', colours: ['#3f7d1c', '#6aa84f', '#a3c46c'] },
  { value: 'walima', label: 'Walima', blurb: 'Royal plum and gold sparkle', type: '#6b2c91', soft: '#ead7f6', wash: '#faf3fd', sticker: 'sparkle', decor: 'sparkles', colours: ['#ffc23d', '#ffa812', '#d6a5f0'] },
  { value: 'aqiqah', label: 'Aqiqah', blurb: 'Soft sky blue, little stars', type: '#237f9e', soft: '#cdeef6', wash: '#f0fafd', sticker: 'moon', decor: 'stars', colours: ['#ffc23d', '#ffffff', '#7fd0e6'] },
  { value: 'iftar', label: 'Iftar', blurb: 'Night blue, swinging lanterns', type: '#1f3b73', soft: '#c8d5f2', wash: '#f1f4fc', sticker: 'lantern', decor: 'lanterns', colours: ['#ffa812', '#ec207a', '#00a9a6'] },
  { value: 'eid', label: 'Eid', blurb: 'Green, a crescent and stars', type: '#0d7d55', soft: '#c3eed7', wash: '#effbf4', sticker: 'moon', decor: 'stars', colours: ['#ffc23d', '#ffffff', '#9be6c4'] },
  { value: 'boishakh', label: 'Pohela Boishakh', blurb: 'Red and white, flying kites', type: '#d7261e', soft: '#ffe2d3', wash: '#fff5ef', sticker: 'kite', decor: 'kites', colours: ['#d7261e', '#ffffff', '#ffa812'] },
  { value: 'birthday', label: 'Birthday', blurb: 'Balloons floating up', type: '#e7358a', soft: '#ffd6ea', wash: '#fff4f9', sticker: 'balloons', decor: 'balloons', colours: ['#ec207a', '#00a9a6', '#ffa812', '#2f9a45'] },
  { value: 'office', label: 'Office', blurb: 'Calm teal, nothing moving', type: '#00807d', soft: '#bfeee9', wash: '#f2fbfa', sticker: 'sparkle', decor: 'none', colours: [] },
  { value: 'festival', label: 'Festival', blurb: "Utshob's pink and marigold confetti", type: '#c0105e', soft: '#f8ecd3', wash: '#fff8ee', sticker: 'sparkle', decor: 'confetti', colours: ['#ec207a', '#ffa812', '#00a9a6', '#2f9a45'] },
]

const BY_VALUE = Object.fromEntries(EVENT_THEMES.map((theme) => [theme.value, theme]))
export const isEventTheme = (value) => Object.hasOwn(BY_VALUE, value)

// The theme an event starts with, by its type.
export const DEFAULT_THEME_BY_TYPE = {
  wedding: 'wedding',
  birthday: 'birthday',
  corporate: 'office',
  religious: 'eid',
  community: 'boishakh',
  other: 'festival',
}
export const defaultThemeFor = (eventType) => DEFAULT_THEME_BY_TYPE[eventType] || 'festival'

// The theme to show for an event (or for { theme, eventType } while a form is being filled in).
export function eventTheme(event) {
  const chosen = event && isEventTheme(event.theme) ? event.theme : defaultThemeFor(event && event.eventType)
  return BY_VALUE[chosen]
}

// The theme as CSS variables, for style={…} on a banner, a ticket or the whole event page.
export function eventThemeStyle(event) {
  const theme = eventTheme(event)
  return { '--type': theme.type, '--type-soft': theme.soft, '--type-wash': theme.wash }
}
