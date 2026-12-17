// The USD -> BDT exchange rate (#77). Anyone can read it; only admins change it
// (routes/api/exchangeRateRoutes.js). The logic lives in utils/exchangeRate.js.
const exchangeRate = require("../utils/exchangeRate");

const toPublicRate = ({ rate, source, updatedAt }) => ({ base: "USD", quote: "BDT", rate, source, updatedAt });

const toPublicHistory = (row) => ({
  id: String(row._id),
  oldRate: row.oldRate,
  newRate: row.newRate,
  oldSource: row.oldSource,
  admin: row.admin && row.admin.name ? { id: String(row.admin._id), name: row.admin.name } : null,
  changedAt: row.changedAt
});

// GET /api/exchange-rate (public)
async function getRate(req, res) {
  res.json({ success: true, data: toPublicRate(await exchangeRate.getRateInfo()) });
}

// PUT /api/admin/exchange-rate  { rate: 122.5 }
async function updateRate(req, res) {
  const body = req.body && typeof req.body === "object" ? req.body : {};
  const { history, ...saved } = await exchangeRate.setRate({ rate: body.rate, adminId: req.user._id });
  const change = toPublicHistory({ ...history.toObject(), admin: { _id: req.user._id, name: req.user.name } });
  res.json({ success: true, data: { ...toPublicRate(saved), change } });
}

// GET /api/admin/exchange-rate/history?limit=20
async function getHistory(req, res) {
  const rows = await exchangeRate.listHistory({ limit: req.query.limit });
  res.json({ success: true, data: rows.map(toPublicHistory) });
}

module.exports = { getRate, updateRate, getHistory };
