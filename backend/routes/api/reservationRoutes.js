const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const reservations = require("../../controllers/reservationController");
const { requireFoodRequester } = require("../../middleware/foodAccess");

// Mounted at /api/reservations  (#28). Reserving itself is POST /api/food-listings/:id/reserve.
const router = express.Router();

router.use(requireFoodRequester);
router.get("/mine", asyncHandler(reservations.listMyReservations));
router.post("/:id/cancel", asyncHandler(reservations.cancelReservation));

module.exports = router;
