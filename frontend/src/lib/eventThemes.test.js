import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_THEME_BY_TYPE, EVENT_THEMES, defaultThemeFor, eventTheme, eventThemeStyle, isEventTheme } from './eventThemes.js'
import { EVENT_TYPES } from './events.js'

test('the themes are the same list the server accepts (backend/models/Event.js)', () => {
  const model = readFileSync(new URL('../../../backend/models/Event.js', import.meta.url), 'utf8')
  const serverList = JSON.parse(/const EVENT_THEMES = (\[[^\]]*\])/.exec(model)[1])
  assert.deepEqual(EVENT_THEMES.map((t) => t.value), serverList)
})

test('every event type starts with a theme, and every theme has what the page draws with', () => {
  for (const { value } of EVENT_TYPES) assert.ok(isEventTheme(DEFAULT_THEME_BY_TYPE[value]), value)
  for (const theme of EVENT_THEMES) {
    for (const key of ['label', 'blurb', 'type', 'soft', 'wash']) assert.ok(theme[key], `${theme.value}.${key}`)
    assert.ok(['petals', 'leaves', 'sparkles', 'stars', 'lanterns', 'kites', 'balloons', 'confetti', 'none'].includes(theme.decor), theme.value)
    assert.ok(['marigold', 'balloons', 'sparkle', 'lantern', 'kite', 'moon', 'leaf'].includes(theme.sticker), theme.value)
  }
})

test("an event shows its chosen theme, or the one that suits its type when none is chosen", () => {
  assert.equal(eventTheme({ eventType: 'wedding', theme: 'holud' }).value, 'holud')
  assert.equal(eventTheme({ eventType: 'wedding', theme: null }).value, 'wedding')
  assert.equal(eventTheme({ eventType: 'corporate' }).value, 'office')
  assert.equal(eventTheme({ eventType: 'religious', theme: 'not-a-theme' }).value, 'eid', 'an unknown theme falls back')
  assert.equal(eventTheme(null).value, 'festival')
  assert.equal(defaultThemeFor('nonsense'), 'festival')
  assert.deepEqual(eventThemeStyle({ eventType: 'birthday' }), { '--type': '#e7358a', '--type-soft': '#ffd6ea', '--type-wash': '#fff4f9' })
})
