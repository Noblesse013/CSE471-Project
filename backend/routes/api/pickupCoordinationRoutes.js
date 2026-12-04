const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const pickups = require("../../controllers/pickupController");
const { listCollectors } = require("../../controllers/collectorController");
const { previewNotification } = require("../../controllers/notificationController");
const { telegramStatus } = require("../../controllers/telegramController");
const { requireRole } = require("../../middleware/requireAuth");

// Assignment 03 pickup coordination. No page uses these yet, and pickups and collectors aren't linked
// to a coordinator, so for now only admins may use them (collectors' phone numbers are private).
// The module that builds pickups can open them to approved coordinators, with an ownership check.
// The guard goes on EACH route: this router is mounted at the root of /api, so router.use() here
// would block every API route.
const admin = requireRole("admin");

const router = express.Router();

router.get("/pickups", admin, asyncHandler(pickups.listPickups));
router.get("/pickups/:id", admin, asyncHandler(pickups.getPickup));
router.patch("/pickups/:id/assignment", admin, asyncHandler(pickups.assignCollector));
router.patch("/pickups/:id/status", admin, asyncHandler(pickups.updatePickupStatus));
router.get("/collectors", admin, asyncHandler(listCollectors));
router.get("/notifications/preview", admin, asyncHandler(previewNotification));
router.get("/integrations/telegram/status", admin, asyncHandler(telegramStatus));

module.exports = router;
