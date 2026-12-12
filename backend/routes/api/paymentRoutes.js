const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireLogin } = require("../../middleware/requireAuth");
const payments = require("../../controllers/paymentController");
const mockGateway = require("../../utils/mockGateway");

// Mounted at /api/payments. The shared SSLCOMMERZ sandbox checkout (#78).
const router = express.Router();

// SSLCOMMERZ posts forms (application/x-www-form-urlencoded), without our login cookie.
// These routes trust nothing in the form except tran_id and val_id; see utils/checkout.js.
const gatewayForm = express.urlencoded({ extended: false, limit: "50kb" });
router.post("/sslcommerz/ipn", gatewayForm, asyncHandler(payments.gatewayIpn));
router.post("/sslcommerz/:kind", gatewayForm, asyncHandler(payments.gatewayReturn));

// LOCAL TESTING ONLY: the stand-in payment page used when SSLCOMMERZ_MOCK=true (404 otherwise,
// and always 404 in production). See utils/mockGateway.js.
router.get("/mock-gateway/:key", asyncHandler(mockGateway.showPage));
router.post("/mock-gateway/:key/:choice", gatewayForm, asyncHandler(mockGateway.finish));

router.get("/:tranId", requireLogin, asyncHandler(payments.getPayment));

module.exports = router;
