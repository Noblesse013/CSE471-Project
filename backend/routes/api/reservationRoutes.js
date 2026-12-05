const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const reservations = require("../../controllers/reservationController");
const pickups = require("../../controllers/pickupController");
const { requireFoodRequester } = require("../../middleware/foodAccess");

// Mounted at /api/reservations  (#28). Reserving itself is POST /api/food-listings/:id/reserve.
const router = express.Router();

router.use(requireFoodRequester);
router.get("/mine", asyncHandler(reservations.listMyReservations));
// #83 The coordinator who reserved arranges a pickup for it.
router.post("/:id/pickup", asyncHandler(pickups.createPickupFromReservation));
router.post("/:id/cancel", asyncHandler(reservations.cancelReservation));

module.exports = router;
