const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireRole } = require("../../middleware/requireAuth");
const ai = require("../../controllers/aiController");
const { receiveFile } = require("../../utils/upload");
const { MAX_AUDIO_BYTES } = require("../../utils/aiVoiceEvent");

// Mounted at /api/ai. AI help is for event hosts (#88).
const router = express.Router();
const host = requireRole("host");

router.get("/usage", host, asyncHandler(ai.getUsage));

// Review before apply (#69): AI only suggests; the host applies or discards.
router.get("/suggestions", host, asyncHandler(ai.listSuggestions));
router.get("/suggestions/:id", host, asyncHandler(ai.getSuggestion));
router.post("/suggestions/:id/apply", host, asyncHandler(ai.applySuggestion));
router.post("/suggestions/:id/discard", host, asyncHandler(ai.discardSuggestion));

// Speak your event: a recording of the host describing a new event -> values for the create form.
// The recording is read in memory, sent to Gemini and dropped; it is never stored.
router.post("/event-from-voice", host, receiveFile("audio", { maxBytes: MAX_AUDIO_BYTES }), asyncHandler(ai.eventFromVoice));

module.exports = router;
