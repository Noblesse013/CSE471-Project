const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const history = require("../../controllers/foodHistoryController");
const { requireLogin } = require("../../middleware/requireAuth");

// Food history. Mounted at /api, so the login guard goes on the route itself.
const router = express.Router();

router.get("/food-history", requireLogin, asyncHandler(history.getFoodHistory));

module.exports = router;
