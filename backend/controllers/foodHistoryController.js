// Donation and waste history. The rules live in utils/foodHistory.js.
const { ApiError } = require("../utils/apiResponse");
const foodHistory = require("../utils/foodHistory");

// GET /api/food-history
//   query: { q, from, to, kind, page, limit }
// A donor sees their own food, a coordinator what they received, an admin everything.
async function getFoodHistory(req, res) {
  const result = await foodHistory.historyPage(req.user, req.query);
  if (result.forbidden) throw new ApiError(403, "NOT_ALLOWED", "Food history isn't available for this account.");
  if (result.error) throw new ApiError(400, "VALIDATION_ERROR", result.error);
  res.json({ success: true, data: result });
}

module.exports = { getFoodHistory };
