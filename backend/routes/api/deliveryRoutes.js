const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const deliveries = require("../../controllers/deliveryController");

const router = express.Router();

router.get("/", asyncHandler(deliveries.listDeliveries));
router.get("/:id", asyncHandler(deliveries.getDelivery));
router.post("/:id/receipt", asyncHandler(deliveries.confirmReceipt));
router.post("/:id/disputes", asyncHandler(deliveries.raiseDispute));

module.exports = router;
