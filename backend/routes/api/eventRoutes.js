const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const events = require("../../controllers/eventController");
const finance = require("../../controllers/eventFinanceController");

// Mounted at /api/events
const router = express.Router();

// Feature 1 - Event planning, invitations, RSVPs and food plan
router.post("/", asyncHandler(events.createEvent));
router.get("/", asyncHandler(events.listEvents));
router.get("/:id", asyncHandler(events.getEvent));
router.patch("/:id", asyncHandler(events.updateEvent));
router.put("/:id/invitation", asyncHandler(events.updateInvitation));
router.patch("/:id/status", asyncHandler(events.updateEventStatus));
router.post("/:id/rsvps", asyncHandler(events.submitRsvp));
router.get("/:id/food-plan", asyncHandler(events.getFoodPlan));
router.patch("/:id/food-plan", asyncHandler(events.applyFoodPlan));

// Feature 2 - Expenses, cost splitting and contributions
router.post("/:id/expenses", asyncHandler(finance.addExpense));
router.get("/:id/expenses", asyncHandler(finance.listExpenses));
router.get("/:id/balances", asyncHandler(finance.getBalances));
router.post("/:id/contributions", asyncHandler(finance.addContribution));
router.get("/:id/contributions", asyncHandler(finance.listContributions));
router.patch("/:id/contributions/:contributionId", asyncHandler(finance.updateContribution));

module.exports = router;
