// AI help for hosts (#88). The Gemini calls and the monthly AI request count live in utils/gemini.js;
// suggestions and applying them in utils/aiSuggestions.js.
const { aiUsage } = require("../utils/gemini");
const suggestions = require("../utils/aiSuggestions");
const AiSuggestion = require("../models/AiSuggestion");
const { readQueryEnum } = require("../utils/eventHelpers");
const { ApiError } = require("../utils/apiResponse");
// AI help for hosts (#88). The Gemini calls and the monthly AI request count live in utils/gemini.js.
const { aiUsage } = require("../utils/gemini");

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
  const { suggestion, event } = await suggestions.applySuggestion(req.params.id, req.user);
  res.json({ success: true, message: "AI's suggestion was applied.", data: { suggestion: suggestions.toPublic(suggestion), event } });
}

// POST /api/ai/suggestions/:id/discard -> the discarded suggestion. The event doesn't change.
async function discardSuggestion(req, res) {
  const suggestion = await suggestions.discardSuggestion(req.params.id, req.user);
  res.json({ success: true, message: "Suggestion discarded. Nothing was changed.", data: suggestions.toPublic(suggestion) });
}

module.exports = { getUsage, listSuggestions, getSuggestion, applySuggestion, discardSuggestion };
module.exports = { getUsage };
