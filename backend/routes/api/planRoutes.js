const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireLogin } = require("../../middleware/requireAuth");
const plans = require("../../controllers/planController");

// Mounted at /api. Plans and each user's subscription (#75).
const router = express.Router();

router.get("/plans", asyncHandler(plans.getPlans)); // public: the plans page works logged out
router.get("/subscriptions/me", requireLogin, asyncHandler(plans.getMySubscription));

module.exports = router;
