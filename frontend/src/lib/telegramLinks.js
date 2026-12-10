// Links that open the bot chat. `app` (tg://) opens the Telegram app directly; the t.me `web` page
// only shows a button that tries to open the app, which does nothing on some browsers. With a code,
// both links carry it so Telegram sends /start <code>. null when the bot isn't set up.
export function telegramLinks(botUsername, code) {
  const bot = String(botUsername || '').replace(/^@/, '').trim()
  if (!bot) return null
  const start = code ? `start=${encodeURIComponent(code)}` : ''
  return {
    app: `tg://resolve?domain=${encodeURIComponent(bot)}${start ? `&${start}` : ''}`,
    web: `https://t.me/${encodeURIComponent(bot)}${start ? `?${start}` : ''}`,
  }
}
