// Run with `npm test` in frontend/.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { INVITATION_FONTS, INVITATION_PALETTES, contrastRatio, findFont, findPalette } from './events.js'

// The server's lists (#74): the ids it accepts and the colours it promises are readable.
const require = createRequire(import.meta.url)
const server = require('../../../backend/utils/invitationDesign.js')

test('palettes and fonts match the server: the same ids and the same colours', () => {
  assert.deepEqual(INVITATION_PALETTES.map((p) => p.value), server.PALETTE_IDS)
  assert.deepEqual(INVITATION_FONTS.map((f) => f.value), server.FONT_IDS)
  for (const palette of INVITATION_PALETTES) {
    const { background, heading, text, accent } = server.PALETTES[palette.value]
    assert.deepEqual(
      { background: palette.background, heading: palette.heading, text: palette.text, accent: palette.accent },
      { background, heading, text, accent },
      palette.value,
    )
  }
})

test('every palette keeps the text readable (contrast at least 4.5:1)', () => {
  for (const p of INVITATION_PALETTES) {
    for (const part of ['heading', 'text', 'accent']) {
      const ratio = contrastRatio(p.background, p[part])
      assert.ok(ratio >= 4.5, `${p.value}: ${part} is only ${ratio.toFixed(2)}:1`)
    }
  }
})

test('findPalette / findFont: only known ids', () => {
  assert.equal(findPalette('rose').heading, '#9F1239')
  assert.equal(findPalette('#ff0000'), null)
  assert.equal(findPalette(null), null)
  assert.match(findFont('serif').family, /serif$/)
  assert.equal(findFont('Comic Sans'), null)
})
