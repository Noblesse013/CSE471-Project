const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const rates = require("../../controllers/exchangeRateController");

// The USD -> BDT exchange rate (#77). Mounted at /api.
const router = express.Router();
const admin = requireRole("admin");

router.get("/exchange-rate", asyncHandler(rates.getRate)); // public: shown next to USD prices
router.put("/admin/exchange-rate", admin, asyncHandler(rates.updateRate));
router.get("/admin/exchange-rate/history", admin, asyncHandler(rates.getHistory));

module.exports = router;
