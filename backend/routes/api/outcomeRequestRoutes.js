const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const requests = require("../../controllers/outcomeRequestController");
const { requireLogin } = require("../../middleware/requireAuth");

// Change requests (corrections and destination changes) that wait for an admin.
// Mounted at /api, so the login guard goes on each route.
const router = express.Router();

router.post("/pickups/:id/outcome-requests", requireLogin, asyncHandler(requests.createRequest));
router.get("/pickups/:id/outcome-requests", requireLogin, asyncHandler(requests.listForPickup));
router.get("/outcome-requests", requireLogin, asyncHandler(requests.listRequests));
router.post("/outcome-requests/:id/decision", requireLogin, asyncHandler(requests.decideRequest));

module.exports = router;
