import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { formatPhone, memberSince, normalizeUsername, phoneProblem, usernameProblem } from './account.js'

test('the username rules match the server (backend/utils/accounts.js)', () => {
  const server = readFileSync(new URL('../../../backend/utils/accounts.js', import.meta.url), 'utf8')
  for (const message of ['Start and end with a letter or a number.', 'No two dots or underscores in a row.', 'Use at least one letter.', 'That username is reserved. Try another.']) {
    assert.ok(server.includes(message), message)
  }
  assert.equal(usernameProblem('demo.host'), null)
  assert.equal(usernameProblem(normalizeUsername(' @Demo_Host1 ')), null)
  assert.match(usernameProblem('ab'), /3 to 30/)
  assert.match(usernameProblem('demo host'), /letters, numbers/)
  assert.match(usernameProblem('demo.'), /Start and end/)
  assert.match(usernameProblem('demo__host'), /in a row/)
  assert.match(usernameProblem('2026'), /one letter/)
  assert.match(usernameProblem('admin'), /reserved/)
})

test('phone numbers: Bangladeshi ones without a code, others with +', () => {
  for (const ok of ['', '01712-345678', '+880 1712 345678', '8801712345678', '+44 20 7946 0958']) assert.equal(phoneProblem(ok), null, ok)
  for (const bad of ['call me', '2079460958', '+1', '0171234']) assert.ok(phoneProblem(bad), bad)
  assert.equal(formatPhone('+8801712345678'), '+880 1712-345678')
  assert.equal(formatPhone('+442079460958'), '+442079460958')
  assert.equal(formatPhone(''), '')
})

test('member since reads as a month and year', () => {
  assert.equal(memberSince('2026-01-14T10:00:00Z'), 'January 2026')
  assert.equal(memberSince(null), '')
})
