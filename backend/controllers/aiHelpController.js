// AI help on one event (#88): budget options (#71). Each feature asks Gemini once through askGemini
// (which counts the request against the plan, #68), checks the answer, and stores what AI proposes
// as suggestions (#69). Nothing on the event changes until the host applies one.
// Routes: /api/events/:id/ai/... (routes/api/eventRoutes.js), for the event's owner only.
const mongoose = require("mongoose");
const { askGemini } = require("../utils/gemini");
const { createSuggestion, toPublic } = require("../utils/aiSuggestions");
const { checkLimit } = require("../utils/planCheck");
const { findEvent, requireObjectBody, rejectUnknownFields } = require("../utils/eventHelpers");
const { assertEditable } = require("./eventController");
const budget = require("../utils/aiBudget");

// The body of a request that takes no options: nothing, or {}.
function readEmptyBody(body) {
  const fields = body === undefined ? {} : requireObjectBody(body);
  rejectUnknownFields(fields, []);
}

// An event AI may suggest changes for: the owner's, and not completed or cancelled.
// Checked before Gemini is asked, so a refused request doesn't use one of the host's AI requests.
async function editableEvent(id) {
  const event = await findEvent(id);
  assertEditable(event);
  return event;
}

// ---------- POST /api/events/:id/ai/budget-options (#71) ----------
// -> 201 { suggestions: [one per option], usage }. The number of options follows the plan:
// Starter 1, Plus 2, Pro 5, Enterprise 10. All of them come from ONE AI request.
async function suggestBudgetOptions(req, res) {
  readEmptyBody(req.body);
  const event = await editableEvent(req.params.id);
  const { limit: count } = await checkLimit(req.user, "budgetOptionsPerEvent");
  const facts = await budget.budgetFacts(event);

  let options;
  const { usage } = await askGemini(req.user, "budget", budget.budgetPrompt(facts, count), {
    event: event._id,
    check: (json) => {
      const result = budget.parseBudgetOptions(json, count);
      options = result.options;
      return result.problem || null;
    }
  });

  // One batch: applying one option closes the others.
  const batch = new mongoose.Types.ObjectId().toString();
  const suggestions = [];
  for (const option of options) {
    suggestions.push(await createSuggestion({
      user: req.user,
      event,
      kind: "budget",
      input: facts,
      output: option,
      changes: { budget: option.total },
      note: `${option.label}: ${option.reason}`,
      batch
    }));
  }
  res.status(201).json({
    success: true,
    message: count === 1
      ? "AI suggested a budget. Review it before applying."
      : `AI suggested ${count} budget options. Compare them and apply the one you want.`,
    data: { suggestions: suggestions.map(toPublic), usage }
  });
}

module.exports = { suggestBudgetOptions, readEmptyBody, editableEvent };
