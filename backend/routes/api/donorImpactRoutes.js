const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const impact = require("../../controllers/donorImpactController");
const { requireLogin } = require("../../middleware/requireAuth");

// My impact (donor and host). Mounted at the root of /api, so the login guard goes on the route.
const router = express.Router();

router.get("/impact/mine", requireLogin, asyncHandler(impact.getMyImpact));

module.exports = router;
