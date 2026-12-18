const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { runPlanExpiryJob } = require("../../controllers/planExpiryController");

// #81 Called by the scheduler, not by a logged-in user. The controller checks CRON_SECRET.
const router = express.Router();

router.get("/plan-expiry", asyncHandler(runPlanExpiryJob));

module.exports = router;
