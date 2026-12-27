import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contrastRatio } from './events.js'
import {
  DESIGNS, OCCASIONS, REVEALS, calendarFile, designsFor, findDesign, googleCalendarLink, mapLink, occasionFor,
} from './invitationDesigns.js'

test('every design keeps its text readable on its card (4.5:1 or more)', () => {
  for (const design of DESIGNS) {
    const { bg, ink, accent } = design.colours
    assert.ok(contrastRatio(ink, bg) >= 4.5, `${design.value}: text ${contrastRatio(ink, bg).toFixed(2)}`)
    assert.ok(contrastRatio(accent, bg) >= 4.5, `${design.value}: accent ${contrastRatio(accent, bg).toFixed(2)}`)
  }
})

test('designs have unique ids, a known opening and a gallery tab', () => {
  const ids = DESIGNS.map((d) => d.value)
  assert.equal(new Set(ids).size, ids.length)
  const tabs = OCCASIONS.map((o) => o.value)
  for (const design of DESIGNS) {
    assert.ok(REVEALS[design.reveal], design.value)
    assert.ok(tabs.includes(design.occasion), design.value)
    assert.match(design.value, /^[a-z_]+$/)
  }
})

test('the gallery opens on the tab for the kind of event', () => {
  assert.equal(occasionFor('wedding'), 'wedding')
  assert.equal(occasionFor('other'), 'all')
  assert.ok(designsFor('birthday').every((d) => d.occasion === 'birthday'))
  assert.equal(designsFor('all').length, DESIGNS.length)
  assert.equal(findDesign('classic'), null)
  assert.equal(findDesign('gaye_holud').bangla, 'গায়ে হলুদ')
})

const event = { title: 'Rafi & Nabila, Walima', eventDate: '2027-01-11T13:00:00.000Z', venue: 'Shapla Hall; Mirpur', division: 'Dhaka' }

test('calendar links get a three-hour slot at the venue', () => {
  const link = new URL(googleCalendarLink(event))
  assert.equal(link.searchParams.get('dates'), '20270111T130000Z/20270111T160000Z')
  assert.equal(link.searchParams.get('location'), 'Shapla Hall; Mirpur, Dhaka')
  const ics = calendarFile(event, new Date('2026-12-25T00:00:00Z'))
  assert.match(ics, /DTSTART:20270111T130000Z\r\nDTEND:20270111T160000Z/)
  assert.match(ics, /SUMMARY:Rafi & Nabila\\, Walima/)
  assert.match(ics, /LOCATION:Shapla Hall\\; Mirpur\\, Dhaka/)
  assert.equal(mapLink(event), 'https://www.google.com/maps/search/?api=1&query=Shapla%20Hall%3B%20Mirpur%2C%20Dhaka')
})

test('the invitation tune stays on its scale', async () => {
  const { TUNE, noteHz } = await import('./music.js')
  assert.ok(TUNE.every((note) => note === null || (Number.isInteger(note) && note >= 0 && note <= 5)))
  assert.equal(TUNE.length % 4, 0)
  assert.ok(Math.abs(noteHz(0) - 293.66) < 0.01)
  assert.ok(Math.abs(noteHz(5) - 587.32) < 0.01) // an octave up
})
