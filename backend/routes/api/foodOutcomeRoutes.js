const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const outcomes = require("../../controllers/foodOutcomeController");
const { requireLogin } = require("../../middleware/requireAuth");

// Food outcomes (#99): what happened to food after it was delivered.
// Mounted at the root of /api like the pickup routes, so the guard goes on EACH route (router.use()
// here would block every API route). The controller decides who may see which outcome: the
// coordinator who received the food, the donor whose food it was, or an admin. Only the orphanage
// that received it confirms what arrived, and only the outreach group that received it records
// what it handed out.
const router = express.Router();

router.get("/pickups/:id/outcome", requireLogin, asyncHandler(outcomes.getPickupOutcome));
router.post("/pickups/:id/outcome/confirm", requireLogin, asyncHandler(outcomes.confirmArrival));
router.post("/pickups/:id/outcome/distributions", requireLogin, asyncHandler(outcomes.recordDistribution));
router.post("/pickups/:id/outcome/disposals", requireLogin, asyncHandler(outcomes.recordDisposal));
router.post("/pickups/:id/outcome/shortages", requireLogin, asyncHandler(outcomes.recordShortage));

module.exports = router;
