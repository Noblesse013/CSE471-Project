// #99 Donation and waste history (Round 5): one endpoint over utils/foodHistory.js, so the role
// scope, search, dates, kinds and per-unit totals are decided on the server.
const { ApiError } = require("../utils/apiResponse");
const foodHistory = require("../utils/foodHistory");

// GET /api/food-history
//   query: { q, from, to, kind, page, limit }
// A donor (or host) sees their own food, a coordinator what their organization received, and an
// admin everything. Anyone else is refused. The page only displays what this returns.
async function getFoodHistory(req, res) {
  const result = await foodHistory.historyPage(req.user, req.query);
  if (result.forbidden) throw new ApiError(403, "NOT_ALLOWED", "Food history isn't available for this account.");
  if (result.error) throw new ApiError(400, "VALIDATION_ERROR", result.error);
  res.json({ success: true, data: result });
}

module.exports = { getFoodHistory };
