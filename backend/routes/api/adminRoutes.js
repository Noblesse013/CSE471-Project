const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const overview = require("../../controllers/adminOverviewController");

// Mounted at /api/admin. The verification queue (/api/admin/credentials) lives in providerRoutes.js.
const router = express.Router();

// The platform overview on the admin dashboard: users by role, events, vendors, surplus food.
router.get("/overview", requireRole("admin"), asyncHandler(overview.getOverview));

module.exports = router;
