const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const pickups = require("../../controllers/pickupController");
const { listCollectors } = require("../../controllers/collectorController");
const { previewNotification } = require("../../controllers/notificationController");
const { telegramStatus } = require("../../controllers/telegramController");

const router = express.Router();

router.get("/pickups", asyncHandler(pickups.listPickups));
router.get("/pickups/:id", asyncHandler(pickups.getPickup));
router.patch("/pickups/:id/assignment", asyncHandler(pickups.assignCollector));
router.patch("/pickups/:id/status", asyncHandler(pickups.updatePickupStatus));
router.get("/collectors", asyncHandler(listCollectors));
router.get("/notifications/preview", asyncHandler(previewNotification));
router.get("/integrations/telegram/status", asyncHandler(telegramStatus));

module.exports = router;
