const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const collectors = require("../../controllers/collectorController");
const { requireApprovedCoordinator } = require("../../middleware/foodAccess");

// Collector accounts (#82). The public setup routes are below the coordinator-only routes in the
// comments so the one-time link can be opened before the collector has a password.
const router = express.Router();

// Public: open and complete a one-time password setup link.
router.get("/setup/:token", asyncHandler(collectors.getSetup));
router.post("/setup", asyncHandler(collectors.completeSetup));

// Approved coordinators manage only their own collectors.
router.get("/mine", requireApprovedCoordinator, asyncHandler(collectors.listMyCollectors));
router.post("/", requireApprovedCoordinator, asyncHandler(collectors.createCollector));
router.patch("/:id", requireApprovedCoordinator, asyncHandler(collectors.updateCollector));
router.post("/:id/deactivate", requireApprovedCoordinator, asyncHandler(collectors.deactivateCollector));
router.post("/:id/setup-link", requireApprovedCoordinator, asyncHandler(collectors.regenerateSetupLink));

module.exports = router;
