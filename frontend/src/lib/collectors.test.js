import { test } from 'node:test'
import assert from 'node:assert/strict'
import { addedNotice, newLinkNotice, setupLinkFrom, setupLinkNote } from './collectors.js'

const collector = { name: 'Karim Ahmed', email: 'karim@example.com' }
const emailed = setupLinkFrom({ setupPath: '/collector/setup/abc', emailed: true }, collector)
const notEmailed = setupLinkFrom({ setupPath: '/collector/setup/abc', emailed: false }, collector)

test('setupLinkFrom keeps the path, who it is for, and whether it was emailed', () => {
  assert.deepEqual(emailed, { path: '/collector/setup/abc', emailed: true, name: 'Karim Ahmed', email: 'karim@example.com' })
  assert.equal(notEmailed.emailed, false)
  // An older backend without `emailed` counts as not emailed, so the coordinator copies it.
  assert.equal(setupLinkFrom({ setupPath: '/collector/setup/abc' }, collector).emailed, false)
  assert.equal(setupLinkFrom({}, collector), null)
  assert.equal(setupLinkFrom(null, collector), null)
})

test('the notices say where the link was emailed', () => {
  assert.equal(addedNotice(emailed), 'Collector added. Setup link emailed to karim@example.com.')
  assert.equal(addedNotice(notEmailed), 'Collector added.')
  assert.equal(newLinkNotice(emailed), 'New setup link emailed to karim@example.com. The earlier link stops working.')
  assert.equal(newLinkNotice(notEmailed), 'New setup link created. The earlier link stops working.')
})

test('the link box asks the coordinator to send it only when the email did not go out', () => {
  assert.deepEqual(setupLinkNote(notEmailed), {
    tone: 'amber',
    text: "We couldn't email the link. Copy it and send it to Karim Ahmed yourself.",
  })
  const note = setupLinkNote(emailed)
  assert.equal(note.tone, 'green')
  assert.match(note.text, /^We emailed this link to karim@example\.com\./)
  assert.equal(setupLinkNote(null), null)
})
