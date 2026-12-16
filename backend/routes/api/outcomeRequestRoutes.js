const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const requests = require("../../controllers/outcomeRequestController");
const { requireLogin } = require("../../middleware/requireAuth");

// Outcome requests (#99, Round 6): corrections and destination changes wait for an admin's review.
// Mounted at the root of /api; the controller checks who may request or list them.
const router = express.Router();

router.post("/pickups/:id/outcome-requests", requireLogin, asyncHandler(requests.createRequest));
router.get("/pickups/:id/outcome-requests", requireLogin, asyncHandler(requests.listForPickup));
router.get("/outcome-requests", requireLogin, asyncHandler(requests.listRequests));
router.post("/outcome-requests/:id/decision", requireLogin, asyncHandler(requests.decideRequest));

module.exports = router;
