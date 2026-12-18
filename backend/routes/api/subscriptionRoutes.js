const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const { BUYER_ROLES } = require("../../controllers/planController");
const subscriptions = require("../../controllers/subscriptionCheckoutController");

// Buying a plan (#80). Mounted at /api. GET /subscriptions/me lives in planRoutes.js (#75).
const router = express.Router();

router.post("/subscriptions/checkout", requireRole(...BUYER_ROLES), asyncHandler(subscriptions.startCheckout));

module.exports = router;
