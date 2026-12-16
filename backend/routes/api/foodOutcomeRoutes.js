const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const outcomes = require("../../controllers/foodOutcomeController");
const { requireLogin } = require("../../middleware/requireAuth");

// Food outcomes (#99): what happened to food after it was delivered.
// Mounted at the root of /api like the pickup routes, so the guard goes on EACH route (router.use()
// here would block every API route). The controller decides who may see which outcome: the
// coordinator who received the food, the donor whose food it was, or an admin.
const router = express.Router();

router.get("/pickups/:id/outcome", requireLogin, asyncHandler(outcomes.getPickupOutcome));

module.exports = router;
