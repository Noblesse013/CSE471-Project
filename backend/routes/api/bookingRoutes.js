const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const bookings = require("../../controllers/bookingController");

// Bookings (#101). Mounted at /api/bookings. See docs/BOOKINGS_API.md.
// Hosts book and cancel; vendors confirm, decline and cancel; either completes; admins only read.
const router = express.Router();
const host = requireRole("host");
const vendor = requireRole("vendor");
const parties = requireRole("host", "vendor");

router.post("/", host, asyncHandler(bookings.createBooking));
router.get("/", requireRole("host", "vendor", "admin"), asyncHandler(bookings.listBookings));
router.get("/:id", requireRole("host", "vendor", "admin"), asyncHandler(bookings.getBooking));
router.post("/:id/confirm", vendor, asyncHandler(bookings.confirmBooking));
router.post("/:id/decline", vendor, asyncHandler(bookings.declineBooking));
router.post("/:id/cancel", parties, asyncHandler(bookings.cancelBooking));
router.post("/:id/complete", parties, asyncHandler(bookings.completeBooking));
router.post("/:id/deposit", host, asyncHandler(bookings.startDeposit));
router.post("/:id/review", host, asyncHandler(bookings.createReview));
router.get("/:id/review", requireRole("host", "vendor", "admin"), asyncHandler(bookings.getReview));

module.exports = router;
