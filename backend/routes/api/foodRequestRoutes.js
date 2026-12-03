const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const requests = require("../../controllers/foodRequestController");
const { requireFoodRequester } = require("../../middleware/foodAccess");

// Mounted at /api/food-requests  (#26 Submit food requests). Approved coordinators only (#23).
const router = express.Router();

router.use(requireFoodRequester);
router.post("/", asyncHandler(requests.createRequest));
router.get("/mine", asyncHandler(requests.listMyRequests));
router.get("/:id", asyncHandler(requests.getRequest));
router.patch("/:id", asyncHandler(requests.updateRequest));
router.post("/:id/cancel", asyncHandler(requests.cancelRequest));

module.exports = router;
