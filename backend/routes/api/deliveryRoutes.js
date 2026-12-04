const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const deliveries = require("../../controllers/deliveryController");
const { requireRole } = require("../../middleware/requireAuth");

// Assignment 03 deliveries: admins only for now (see pickupCoordinationRoutes.js).
const admin = requireRole("admin");

const router = express.Router();

router.get("/", admin, asyncHandler(deliveries.listDeliveries));
router.get("/:id", admin, asyncHandler(deliveries.getDelivery));
router.post("/:id/receipt", admin, asyncHandler(deliveries.confirmReceipt));
router.post("/:id/disputes", admin, asyncHandler(deliveries.raiseDispute));

module.exports = router;
