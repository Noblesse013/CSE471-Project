// AI help for hosts (#88). The Gemini calls and the monthly AI request count live in utils/gemini.js.
const { aiUsage } = require("../utils/gemini");

// GET /api/ai/usage -> { used, limit, resetsOn }: the "AI requests: 4 of 10 this month" line.
async function getUsage(req, res) {
  res.json({ success: true, data: await aiUsage(req.user) });
}

module.exports = { getUsage };
