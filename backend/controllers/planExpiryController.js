// #81 Daily plan expiry. Called by the scheduler with "Authorization: Bearer $CRON_SECRET",
// checked by the pickup reminder cron's requireCronSecret (#87).
const { requireCronSecret } = require("./cronController");
const { runPlanExpiry } = require("../utils/planExpiry");

// GET /api/cron/plan-expiry -> { at, expired, reminded }
async function runPlanExpiryJob(req, res) {
  requireCronSecret(req);
  const now = new Date();
  res.json({ success: true, data: { at: now.toISOString(), ...(await runPlanExpiry(now)) } });
}

module.exports = { runPlanExpiryJob };
