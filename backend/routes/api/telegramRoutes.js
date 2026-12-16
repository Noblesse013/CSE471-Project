const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const telegram = require("../../controllers/telegramLinkController");
const { requireLogin } = require("../../middleware/requireAuth");

// Mounted at /api/telegram. The webhook is called by Telegram (secret header, no cookie); the
// settings routes are for the logged-in user (#86).
const router = express.Router();

router.post("/webhook", asyncHandler(telegram.webhook));

router.get("/status", requireLogin, asyncHandler(telegram.getStatus));
router.post("/link-code", requireLogin, asyncHandler(telegram.createLinkCode));
router.post("/unlink", requireLogin, asyncHandler(telegram.unlink));
router.patch("/reminders", requireLogin, asyncHandler(telegram.setReminders));

module.exports = router;
