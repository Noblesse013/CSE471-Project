// Links that open the bot chat: `web` (t.me) works in every browser and opens the app on phones;
// `app` (tg://) opens the Telegram desktop app directly, but some browsers ignore it. With a code,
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
