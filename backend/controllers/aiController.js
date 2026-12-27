// AI help for hosts (#88). The Gemini calls and the monthly AI request count live in utils/gemini.js;
// suggestions and applying them in utils/aiSuggestions.js.
const { aiUsage, askGemini } = require("../utils/gemini");
const voice = require("../utils/aiVoiceEvent");
const suggestions = require("../utils/aiSuggestions");
const AiSuggestion = require("../models/AiSuggestion");
const { readQueryEnum } = require("../utils/eventHelpers");
const { ApiError } = require("../utils/apiResponse");

// GET /api/ai/usage -> { used, limit, resetsOn }: the "AI requests: 4 of 10 this month" line.
async function getUsage(req, res) {
  res.json({ success: true, data: await aiUsage(req.user) });
}

// GET /api/ai/suggestions?event=<eventId>&status=pending -> the host's suggestions for one event.
async function listSuggestions(req, res) {
  if (!req.query.event) throw new ApiError(400, "VALIDATION_ERROR", "Add ?event=<event id>.");
  const status = readQueryEnum(req.query, "status", AiSuggestion.SUGGESTION_STATUSES);
  const list = await suggestions.listSuggestions(req.user, req.query.event, status);
  res.json({ success: true, count: list.length, data: list.map(suggestions.toPublic) });
}

// GET /api/ai/suggestions/:id
async function getSuggestion(req, res) {
  res.json({ success: true, data: suggestions.toPublic(await suggestions.findOwnSuggestion(req.params.id, req.user)) });
}

// POST /api/ai/suggestions/:id/apply -> { suggestion, event }
async function applySuggestion(req, res) {
  const { suggestion, event, changed } = await suggestions.applySuggestion(req.params.id, req.user);
  res.json({
    success: true,
    message: changed ? "AI's suggestion was applied." : "Your event already matched AI's suggestion, so nothing changed.",
    data: { suggestion: suggestions.toPublic(suggestion), event, changed }
  });
}

// POST /api/ai/suggestions/:id/discard -> the discarded suggestion. The event doesn't change.
async function discardSuggestion(req, res) {
  const suggestion = await suggestions.discardSuggestion(req.params.id, req.user);
  res.json({ success: true, message: "Suggestion discarded. Nothing was changed.", data: suggestions.toPublic(suggestion) });
}

// POST /api/ai/event-from-voice (multipart, the WAV recording in "audio")
// -> { transcript, fields: { title, eventType, eventDate, eventTime, division, venue, guestCount,
//      budget, dietaryTags }, found: [names of the fields it filled], usage }
// Nothing is saved: the host picks which values go into the create-event form. A recording with no
// event details in it still counts as an AI request (Gemini listened to it), and says so.
async function eventFromVoice(req, res) {
  const recording = voice.readRecording(req.file);
  let result;
  const { usage } = await askGemini(req.user, "voice_event", voice.voiceEventPrompt(), {
    file: recording,
    check: (json) => {
      const parsed = voice.parseVoiceEvent(json);
      result = parsed.result;
      return parsed.problem || null;
    }
  });
  const { transcript, ...fields } = result;
  const found = voice.foundFields(result);
  res.json({
    success: true,
    message: found.length
      ? "Here's what AI heard. Pick the details to put in the form."
      : "AI couldn't find any event details in that recording. Try again, and say the kind of event, the date, the place, the guests and the budget.",
    data: { transcript, fields, found, usage }
  });
}

module.exports = { getUsage, listSuggestions, getSuggestion, applySuggestion, discardSuggestion, eventFromVoice };
