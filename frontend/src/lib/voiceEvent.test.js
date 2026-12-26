import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import { eventFormValues } from './events.js'
import { DEFAULT_TIME, voiceChoices, voicePatch } from './voiceEvent.js'
import { encodeWav, formatSeconds } from './voiceRecorder.js'

const FIELDS = {
  title: 'গায়ে হলুদ, চট্টগ্রাম', eventType: 'wedding', eventDate: '2027-03-15', eventTime: '19:00',
  division: 'Chattogram', venue: 'Hotel Agrabad', guestCount: 200, budget: 300000, dietaryTags: ['halal'],
}
const empty = () => eventFormValues(null, { organizerName: 'Demo Host' })

test('an empty form: every value AI heard is offered and ticked', () => {
  const choices = voiceChoices(FIELDS, empty(), { halal: 'Halal' })
  assert.deepEqual(choices.map((c) => c.key), ['title', 'eventType', 'eventDate', 'division', 'venue', 'guestCount', 'budget', 'dietaryTags'])
  assert.ok(choices.every((c) => c.checked && c.current === ''))
  const patch = voicePatch(choices, new Set(choices.map((c) => c.key)))
  assert.deepEqual(patch, {
    title: FIELDS.title, eventType: 'wedding', eventDate: '2027-03-15T19:00', division: 'Chattogram',
    venue: 'Hotel Agrabad', guestCount: '200', budget: '300000', dietaryTags: ['halal'],
  })
  assert.equal(choices.find((c) => c.key === 'budget').shown, '৳3,00,000')
  assert.equal(choices.find((c) => c.key === 'dietaryTags').shown, '+ Halal')
  assert.match(choices.find((c) => c.key === 'eventDate').shown, /15 Mar 2027, 19:00/)
})

test('what the host already typed is not ticked, and the same value is not offered again', () => {
  const values = { ...empty(), title: 'Rima weds Arif', guestCount: '200', dietaryTags: ['halal', 'vegan'] }
  const choices = voiceChoices(FIELDS, values)
  const title = choices.find((c) => c.key === 'title')
  assert.equal(title.checked, false)
  assert.equal(title.current, 'Rima weds Arif')
  assert.equal(choices.find((c) => c.key === 'guestCount'), undefined)
  assert.equal(choices.find((c) => c.key === 'dietaryTags'), undefined)
  // Only the ticked ones go in.
  assert.deepEqual(voicePatch(choices, new Set(['venue'])), { venue: 'Hotel Agrabad' })
})

test('a date with no time gets 6 pm and says so; diets are added, not replaced', () => {
  const choices = voiceChoices({ ...FIELDS, eventTime: null, dietaryTags: ['halal'] }, { ...empty(), dietaryTags: ['vegan'] })
  const date = choices.find((c) => c.key === 'eventDate')
  assert.equal(date.value, `2027-03-15T${DEFAULT_TIME}`)
  assert.equal(date.timeGuessed, true)
  assert.deepEqual(choices.find((c) => c.key === 'dietaryTags').value, ['vegan', 'halal'])
})

test('nothing heard: no choices', () => {
  const none = { title: null, eventType: null, eventDate: null, eventTime: null, division: null, venue: null, guestCount: null, budget: null, dietaryTags: [] }
  assert.deepEqual(voiceChoices(none, empty()), [])
  assert.deepEqual(voiceChoices(null, empty()), [])
})

test("the browser's WAV file is one the server reads (backend/utils/aiVoiceEvent.js)", () => {
  const require = createRequire(import.meta.url)
  const { wavSeconds } = require('../../../backend/utils/aiVoiceEvent.js')
  const samples = new Float32Array(16000 * 3).map((_, i) => Math.sin(i / 10) * 1.5) // past ±1 is clipped
  const bytes = Buffer.from(encodeWav(samples, 16000))
  assert.equal(bytes.length, 44 + samples.length * 2)
  assert.equal(wavSeconds(bytes), 3)
  assert.equal(bytes.readInt16LE(44 + 2 * 16), 0x7fff) // sin(1.6) * 1.5 > 1
})

test('the recording timer', () => {
  assert.equal(formatSeconds(0), '0:00')
  assert.equal(formatSeconds(9.7), '0:09')
  assert.equal(formatSeconds(75), '1:15')
})
