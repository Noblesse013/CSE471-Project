// API 7 - GET /api/integrations/telegram/status?verify=true
// Checks the bot token with Telegram. Never sends a message and never returns the token.
async function telegramStatus(req, res) {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const result = { configured: Boolean(token), connected: false };

  if (token && req.query.verify === "true") {
    try {
      const response = await fetch(`https://api.telegram.org/bot${token}/getMe`);
      const body = await response.json();
      result.connected = body.ok === true;
    } catch (error) {
      result.error = "Could not reach Telegram.";
    }
  }

  res.json({ success: true, data: result });
}

module.exports = { telegramStatus };
