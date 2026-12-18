// AI help on one event (#88): budget options (#71), food plans (#72), invitation wording (#73) and
// designs (#74). Each feature asks Gemini once through askGemini
// (which counts the request against the plan, #68), checks the answer, and stores what AI proposes
// as suggestions (#69). Nothing on the event changes until the host applies one.
// Routes: /api/events/:id/ai/... (routes/api/eventRoutes.js), for the event's owner only.
const mongoose = require("mongoose");
const { askGemini } = require("../utils/gemini");
const { createSuggestion, toPublic } = require("../utils/aiSuggestions");
const { checkLimit } = require("../utils/planCheck");
const { findEvent, requireObjectBody, rejectUnknownFields } = require("../utils/eventHelpers");
const { ApiError } = require("../utils/apiResponse");
const { assertEditable, buildFoodPlan } = require("./eventController");
const budget = require("../utils/aiBudget");
const foodPlan = require("../utils/aiFoodPlan");
const wording = require("../utils/aiWording");
const design = require("../utils/aiDesign");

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

// An editable event with a saved invitation whose RSVP deadline hasn't passed. AI's invitation
// suggestions are applied to the saved invitation (it holds the RSVP deadline), and saveInvitation
// refuses a past deadline, so both are checked before asking AI (a refused suggestion would only
// cost the host an AI request).
async function eventWithInvitation(id, what) {
  const event = await editableEvent(id);
  if (!event.invitation) {
    throw new ApiError(409, "INVITATION_NOT_SET_UP", `Save the invitation once (with its RSVP deadline), then ask AI for ${what}.`);
  }
  if (event.invitation.rsvpDeadline <= new Date()) {
    throw new ApiError(409, "RSVP_DEADLINE_PASSED", `The RSVP deadline has passed; update it before asking AI for ${what}.`);
  }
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

// ---------- POST /api/events/:id/ai/food-plan (#72) ----------
// -> 201 { suggestion, usage }. How much of each dish to make for the planning headcount (the same
// headcount as the food plan), covering every diet. Applying it updates the menu quantities.
async function suggestFoodPlan(req, res) {
  readEmptyBody(req.body);
  const event = await editableEvent(req.params.id);
  if (event.menu.length === 0) throw new ApiError(409, "MENU_EMPTY", "Add dishes to the menu first, then ask AI to plan the amounts.");
  const { headcount } = buildFoodPlan(event);
  if (headcount === 0) throw new ApiError(409, "NO_GUESTS_TO_PLAN", "Nobody is coming yet, so there is no food to plan.");
  const facts = foodPlan.foodPlanFacts(event);

  let plan;
  const { usage } = await askGemini(req.user, "food_plan", foodPlan.foodPlanPrompt(facts), {
    event: event._id,
    check: (json) => {
      const result = foodPlan.parseFoodPlan(json, event, headcount);
      plan = result.plan;
      return result.problem || null;
    }
  });

  const { menu, ...output } = plan;
  const suggestion = await createSuggestion({
    user: req.user,
    event,
    kind: "food_plan",
    input: facts,
    output,
    changes: { menu },
    note: output.summary || `Planned for ${headcount} people.`
  });
  res.status(201).json({
    success: true,
    message: `AI planned the food for ${headcount} people. Review it before applying.`,
    data: { suggestion: toPublic(suggestion), usage }
  });
}

// ---------- POST /api/events/:id/ai/invitation-wording (#73)   body: { tone, language? } ----------
// -> 201 { suggestion, usage }. AI writes or improves the invitation text in the tone asked for
// (formal, friendly, festive), in English or Bangla. The date, time and venue stay the event's own:
// the text uses {date} and {venue}. Applying it replaces the invitation message.
async function suggestInvitationWording(req, res) {
  const options = wording.readWordingRequest(req.body);
  const event = await eventWithInvitation(req.params.id, "wording");
  const facts = wording.wordingFacts(event, options);

  let result;
  const { usage } = await askGemini(req.user, "wording", wording.wordingPrompt(facts), {
    event: event._id,
    check: (json) => {
      const parsed = wording.parseWording(json, { part: facts.partOfDay });
      result = parsed.wording;
      return parsed.problem || null;
    }
  });

  const tone = options.tone[0].toUpperCase() + options.tone.slice(1);
  const suggestion = await createSuggestion({
    user: req.user,
    event,
    kind: "wording",
    input: facts,
    output: { ...result, tone: options.tone, language: options.language },
    changes: { message: result.text },
    note: `${tone} wording in ${wording.LANGUAGES[options.language]}. The date, time and venue are filled in from your event.`
  });
  res.status(201).json({
    success: true,
    message: "AI wrote the invitation text. Review it before applying.",
    data: { suggestion: toPublic(suggestion), usage }
  });
}

// ---------- POST /api/events/:id/ai/invitation-design (#74) ----------
// -> 201 { suggestion, usage }. AI picks a template, colour palette and font from the app's own
// lists to fit the event. Applying it changes only those three; the text, picture and deadline stay.
async function suggestInvitationDesign(req, res) {
  readEmptyBody(req.body);
  const event = await eventWithInvitation(req.params.id, "a design");
  const facts = design.designFacts(event);

  let result;
  const { usage } = await askGemini(req.user, "template", design.designPrompt(facts), {
    event: event._id,
    check: (json) => {
      const parsed = design.parseDesign(json);
      result = parsed.design;
      return parsed.problem || null;
    }
  });

  const { reason, ...changes } = result;
  const suggestion = await createSuggestion({
    user: req.user,
    event,
    kind: "template",
    input: facts,
    output: result,
    changes,
    note: reason
  });
  res.status(201).json({
    success: true,
    message: "AI suggested a design. Compare it with your invitation before applying.",
    data: { suggestion: toPublic(suggestion), usage }
  });
}

module.exports = {
  suggestBudgetOptions, suggestFoodPlan, suggestInvitationWording, suggestInvitationDesign, readEmptyBody, editableEvent
};
