const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const { requireEventOwner } = require("../../utils/eventHelpers");
const { receiveFile } = require("../../utils/upload");
const events = require("../../controllers/eventController");
const finance = require("../../controllers/eventFinanceController");
const reports = require("../../controllers/eventReportController");

// Mounted at /api/events
const router = express.Router();

// Only Event Hosts use these routes. Vendors, donors, coordinators and admins get 403.
const host = requireRole("host");
// A host, and the event at :id is theirs (otherwise 404).
const owner = [host, requireEventOwner];

// Feature 1 - Event planning, invitations, RSVPs and food plan
router.post("/", host, asyncHandler(events.createEvent));
router.get("/", host, asyncHandler(events.listEvents));
// "2 of 3 active events" (#70). Before /:id, or "active-limit" would be read as an event id.
router.get("/active-limit", host, asyncHandler(events.getActiveEventLimit));
// All the host's events in one report (#100, Enterprise). Before /:id for the same reason.
router.get("/reports/consolidated", host, asyncHandler(reports.getConsolidatedReport));
router.get("/:id", owner, asyncHandler(events.getEvent));
router.patch("/:id", owner, asyncHandler(events.updateEvent));
router.delete("/:id", owner, asyncHandler(events.deleteEvent));
router.put("/:id/invitation", owner, asyncHandler(events.updateInvitation));
// Cover picture (multipart/form-data, field "cover"). The owner check runs before the file is read.
router.post("/:id/invitation/cover", owner, receiveFile("cover"), asyncHandler(events.uploadInvitationCover));
router.post("/:id/invitation/regenerate", owner, asyncHandler(events.regenerateInvitationLink));
router.patch("/:id/status", owner, asyncHandler(events.updateEventStatus));
// Guests reply without an account.
router.post("/:id/rsvps", asyncHandler(events.submitRsvp));
router.get("/:id/rsvps", owner, asyncHandler(events.getEventRsvps));
router.get("/:id/food-plan", owner, asyncHandler(events.getFoodPlan));
router.patch("/:id/food-plan", owner, asyncHandler(events.applyFoodPlan));
router.post("/:id/food-plan/reject", owner, asyncHandler(events.rejectFoodPlan));

// Feature 2 - Expenses, cost splitting and contributions
router.post("/:id/expenses", owner, asyncHandler(finance.addExpense));
router.get("/:id/expenses", owner, asyncHandler(finance.listExpenses));
router.get("/:id/balances", owner, asyncHandler(finance.getBalances));
router.post("/:id/contributions", owner, asyncHandler(finance.addContribution));
router.get("/:id/contributions", owner, asyncHandler(finance.listContributions));
router.patch("/:id/contributions/:contributionId", owner, asyncHandler(finance.updateContribution));
// Pay a cash or sponsorship pledge online through the shared sandbox checkout (#78, #97).
router.post("/:id/contributions/:contributionId/checkout", owner, asyncHandler(finance.startContributionCheckout));

// Reports (#100): money and food outcomes. On screen for every plan; the file from Plus up.
router.get("/:id/report", owner, asyncHandler(reports.getEventReport));
router.get("/:id/report/download", owner, asyncHandler(reports.downloadEventReport));

module.exports = router;
