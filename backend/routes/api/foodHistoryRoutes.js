const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const history = require("../../controllers/foodHistoryController");
const { requireLogin } = require("../../middleware/requireAuth");

// Food history (#99, Round 5). Mounted at the root of /api like the outcome routes, so the login
// guard goes on the route itself. The controller scopes every record by the logged-in user.
const router = express.Router();

router.get("/food-history", requireLogin, asyncHandler(history.getFoodHistory));

module.exports = router;
