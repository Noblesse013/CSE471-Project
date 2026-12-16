import { test, describe } from 'node:test'
import assert from 'node:assert/strict'
import { telegramLinks } from './telegramLinks.js'

describe('telegramLinks', () => {
  test('opens the bot chat in the app and on the web', () => {
    assert.deepEqual(telegramLinks('UtshobBot'), {
      app: 'tg://resolve?domain=UtshobBot',
      web: 'https://t.me/UtshobBot',
    })
  })

  test('carries a link code so Telegram sends /start <code>', () => {
    assert.deepEqual(telegramLinks('@UtshobBot', 'Ab12_x-Y'), {
      app: 'tg://resolve?domain=UtshobBot&start=Ab12_x-Y',
      web: 'https://t.me/UtshobBot?start=Ab12_x-Y',
    })
  })

  test('is null when the bot is not set up', () => {
    assert.equal(telegramLinks(''), null)
    assert.equal(telegramLinks(null), null)
  })
})
