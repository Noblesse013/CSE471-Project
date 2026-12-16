const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireLogin } = require("../../middleware/requireAuth");
const payments = require("../../controllers/paymentController");

// Mounted at /api/payments. The shared SSLCOMMERZ sandbox checkout (#78).
const router = express.Router();

// SSLCOMMERZ posts forms (application/x-www-form-urlencoded), without our login cookie.
// These routes trust nothing in the form except tran_id and val_id; see utils/checkout.js.
const gatewayForm = express.urlencoded({ extended: false, limit: "50kb" });
router.post("/sslcommerz/ipn", gatewayForm, asyncHandler(payments.gatewayIpn));
router.post("/sslcommerz/:kind", gatewayForm, asyncHandler(payments.gatewayReturn));

router.get("/:tranId", requireLogin, asyncHandler(payments.getPayment));

module.exports = router;
