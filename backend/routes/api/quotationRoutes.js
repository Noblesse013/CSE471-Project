const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const quotations = require("../../controllers/quotationController");

// Provider quotations (#101). Mounted at /api/quotations. See docs/BOOKINGS_API.md.
// Hosts request, compare, revise and approve; vendors answer; admins can only read.
const router = express.Router();
const host = requireRole("host");
const vendor = requireRole("vendor");
const readers = requireRole("host", "vendor", "admin");

router.post("/", host, asyncHandler(quotations.createQuotation));
router.get("/", readers, asyncHandler(quotations.listQuotations));
router.get("/:id", readers, asyncHandler(quotations.getQuotation));
router.post("/:id/quote", vendor, asyncHandler(quotations.sendQuote));
router.post("/:id/revision-request", host, asyncHandler(quotations.requestRevision));
router.post("/:id/approve", host, asyncHandler(quotations.approveQuotation));
router.post("/:id/reject", requireRole("host", "vendor"), asyncHandler(quotations.rejectQuotation));
router.post("/:id/withdraw", host, asyncHandler(quotations.withdrawQuotation));

module.exports = router;
