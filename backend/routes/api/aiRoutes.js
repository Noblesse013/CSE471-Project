const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const ai = require("../../controllers/aiController");

// Mounted at /api/ai. AI help is for event hosts (#88).
const router = express.Router();

router.get("/usage", requireRole("host"), asyncHandler(ai.getUsage));

module.exports = router;
