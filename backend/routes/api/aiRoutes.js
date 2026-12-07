const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const ai = require("../../controllers/aiController");

// Mounted at /api/ai. AI help is for event hosts (#88).
const router = express.Router();
const host = requireRole("host");

router.get("/usage", host, asyncHandler(ai.getUsage));

// Review before apply (#69): AI only suggests; the host applies or discards.
router.get("/suggestions", host, asyncHandler(ai.listSuggestions));
router.get("/suggestions/:id", host, asyncHandler(ai.getSuggestion));
router.post("/suggestions/:id/apply", host, asyncHandler(ai.applySuggestion));
router.post("/suggestions/:id/discard", host, asyncHandler(ai.discardSuggestion));

router.get("/usage", requireRole("host"), asyncHandler(ai.getUsage));

module.exports = router;
