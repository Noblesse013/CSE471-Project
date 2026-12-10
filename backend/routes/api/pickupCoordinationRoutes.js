const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const pickups = require("../../controllers/pickupController");
const { listCollectors } = require("../../controllers/collectorController");
const { previewNotification } = require("../../controllers/notificationController");
const { telegramStatus } = require("../../controllers/telegramController");
const { requireRole } = require("../../middleware/requireAuth");
const { requirePickupAccess, requirePickupStatusAccess } = require("../../middleware/foodAccess");

// Pickups are used by the coordinator who arranged them (#83); admins can see all of them.
// Collectors' phone numbers stay private, so the admin collector list and the notification /
// Telegram tools are still admin-only.
// The guard goes on EACH route: this router is mounted at the root of /api, so router.use() here
// would block every API route.
const admin = requireRole("admin");

const router = express.Router();

router.get("/pickups", requirePickupAccess, asyncHandler(pickups.listPickups));
router.get("/pickups/assigned", requireRole("collector"), asyncHandler(pickups.listAssignedPickups));
router.get("/pickups/:id", requirePickupAccess, asyncHandler(pickups.getPickup));
router.patch("/pickups/:id/assignment", requirePickupAccess, asyncHandler(pickups.assignCollector));
router.patch("/pickups/:id/status", requirePickupStatusAccess, asyncHandler(pickups.updatePickupStatus));
// #85 Collectors report delays on their own pickups; coordinators cancel their own pickups.
router.post("/pickups/:id/delay", requirePickupStatusAccess, asyncHandler(pickups.reportDelay));
// #87 Only the assigned collector can report a problem; it never changes the status.
router.post("/pickups/:id/problem", requireRole("collector"), asyncHandler(pickups.reportProblem));
router.post("/pickups/:id/cancel", requirePickupAccess, asyncHandler(pickups.cancelPickup));
router.get("/collectors", admin, asyncHandler(listCollectors));
router.get("/notifications/preview", admin, asyncHandler(previewNotification));
router.get("/integrations/telegram/status", admin, asyncHandler(telegramStatus));

module.exports = router;
