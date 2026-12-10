const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const cron = require("../../controllers/cronController");

// #87 Called by the scheduler, not by a logged-in user. The controller checks CRON_SECRET.
const router = express.Router();

router.get("/pickup-reminders", asyncHandler(cron.runPickupReminders));

module.exports = router;
