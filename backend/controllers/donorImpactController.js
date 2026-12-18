// My impact for donors and hosts: one endpoint over utils/donorImpact.js, so every number comes
// from the user's own delivered food.
const { ApiError } = require("../utils/apiResponse");
const { impactFor } = require("../utils/donorImpact");

// GET /api/impact/mine
async function getMyImpact(req, res) {
  const impact = await impactFor(req.user);
  if (impact.forbidden) throw new ApiError(403, "NOT_ALLOWED", "Impact is shown to the people who share food.");
  res.json({ success: true, data: impact });
}

module.exports = { getMyImpact };
