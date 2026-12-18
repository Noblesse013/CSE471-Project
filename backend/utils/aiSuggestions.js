// AI suggests, the host decides (#69). The AI features (#71 budgets, #72 food plans, #73 invitation
// wording, #74 designs) store what AI proposes as a suggestion; nothing changes until the host applies it.
//
//   const { checkChanges, createSuggestion } = require("../utils/aiSuggestions");
//   const { answer } = await askGemini(req.user, "budget", prompt, {
//     event: event._id,
//     check: (json) => checkChanges("budget", { budget: json.total })   // reject bad AI output early
//   });
//   const suggestion = await createSuggestion({
//     user: req.user, event, kind: "budget", input: facts, output: answer,
//     changes: { budget: answer.total }, note: answer.reason
//   });
//
// Applying goes through the same functions as the edit form and the invitation editor
// (editEvent, saveInvitation in eventController.js), so AI can't do anything a manual edit can't.
const mongoose = require("mongoose");
const AiSuggestion = require("../models/AiSuggestion");
const Event = require("../models/Event");
const { ApiError } = require("./apiResponse");
const { canManageEvent } = require("./eventHelpers");
const events = require("../controllers/eventController");

// What each kind of suggestion may change: the event's details, or its invitation.
const KINDS = Object.freeze({
  budget: { target: "event", fields: ["budget", "menu"] },
  food_plan: { target: "event", fields: ["menu"] },
  wording: { target: "invitation", fields: ["message"] },
  template: { target: "invitation", fields: ["template", "palette", "font"] }
});

const MENU_ITEM_FIELDS = ["name", "category", "portionPerGuest", "unit", "unitPrice", "dietaryTags"];
const APPLIED_NOTE = "Applied an AI suggestion.";

// null if `changes` is something the host could save by hand for this kind, otherwise what's wrong.
// Uses the same rules as the edit form and the invitation editor.
function checkChanges(kind, changes) {
  const spec = KINDS[kind];
  if (!spec) return `unknown kind "${kind}"`;
  if (!changes || typeof changes !== "object" || Array.isArray(changes)) return "changes must be an object";
  const keys = Object.keys(changes);
  if (keys.length === 0) return "the suggestion changes nothing";
  const extra = keys.find((key) => !spec.fields.includes(key));
  if (extra) return `a ${kind} suggestion can't change ${extra}`;
  try {
    if (spec.target === "event") events.parseEventFields(changes, { partial: true });
    else events.readInvitationText(changes, { required: false });
  } catch (error) {
    return error.message;
  }
  return null;
}

// The current values of the fields a suggestion would change, for the review box.
function currentValues(event, kind) {
  const { target, fields } = KINDS[kind];
  const plain = event.toObject();
  const source = target === "event" ? plain : (plain.invitation || {});
  return Object.fromEntries(fields.map((field) => {
    if (field === "menu") {
      return [field, (plain.menu || []).map((item) => Object.fromEntries(MENU_ITEM_FIELDS.map((f) => [f, item[f] ?? (f === "unitPrice" ? 0 : null)])))];
    }
    return [field, source[field] ?? null];
  }));
}

// Stores a suggestion. `changes` must pass checkChanges: call it in askGemini's check first, so
// bad AI output is rejected before it's counted as a usable answer.
// `batch`: an id shared by suggestions offered side by side as one choice (#71); applying one
// discards the rest.
async function createSuggestion({ user, event, kind, input = null, output = null, changes, note = "", batch = null }) {
  const problem = checkChanges(kind, changes);
  if (problem) throw new Error(`createSuggestion: ${problem}`);
  const before = currentValues(event, kind);
  return AiSuggestion.create({
    user: user._id,
    event: event._id,
    kind,
    input,
    output,
    changes,
    before: Object.fromEntries(Object.keys(changes).map((field) => [field, before[field]])),
    note: String(note || "").slice(0, 500),
    eventVersion: event.__v,
    batch
  });
}

function toPublic(suggestion) {
  const s = suggestion.toObject ? suggestion.toObject() : suggestion;
  return {
    _id: s._id,
    event: s.event,
    kind: s.kind,
    status: s.status,
    before: s.before,
    changes: s.changes,
    note: s.note,
    output: s.output,
    batch: s.batch || null,
    createdAt: s.createdAt,
    decidedAt: s.decidedAt
  };
}

const notFound = () => new ApiError(404, "SUGGESTION_NOT_FOUND", "Suggestion not found.");
const outdated = () => new ApiError(409, "SUGGESTION_OUTDATED",
  "The event changed since AI made this suggestion, so it can't be applied. Ask AI again.");
const alreadyDecided = (status) => new ApiError(409, `SUGGESTION_${status.toUpperCase()}`,
  `This suggestion was already ${status}.`);

// The host's own suggestion (anyone else's answers 404, like a missing one).
async function findOwnSuggestion(id, user) {
  if (!mongoose.isValidObjectId(id)) throw notFound();
  const suggestion = await AiSuggestion.findById(id);
  if (!suggestion || !suggestion.user.equals(user._id)) throw notFound();
  return suggestion;
}

// The host's suggestions for one of their events, newest first.
async function listSuggestions(user, eventId, status) {
  if (!mongoose.isValidObjectId(eventId)) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  const event = await Event.findById(eventId).select("owner");
  if (!canManageEvent(user, event)) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  const filter = { event: event._id, user: user._id, ...(status ? { status } : {}) };
  return AiSuggestion.find(filter).sort({ createdAt: -1, _id: -1 }).limit(50);
}

// Once one suggestion of a batch is applied, the others can't be chosen any more.
async function closeBatch(applied) {
  if (!applied.batch) return;
  await AiSuggestion.updateMany(
    { batch: applied.batch, _id: { $ne: applied._id }, status: "pending" },
    { $set: { status: "discarded", decidedAt: new Date() } }
  );
}

// Applies a pending suggestion once, only if the event hasn't changed since it was made.
// Returns { suggestion, event, changed }. changed is false when the event already had AI's values:
// the suggestion still counts as applied (it can't be applied again), but nothing was saved.
// If the change is refused (e.g. the event is locked, or the value breaks a rule), the suggestion
// stays pending and the same error as a manual edit is thrown.
async function applySuggestion(id, user) {
  const suggestion = await findOwnSuggestion(id, user);
  if (suggestion.status !== "pending") throw alreadyDecided(suggestion.status);
  const event = await Event.findById(suggestion.event).select("owner __v invitation");
  if (!canManageEvent(user, event)) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  if (event.__v !== suggestion.eventVersion) throw outdated();

  // Claim it first, so two Apply clicks at once can't both apply it.
  const claimed = await AiSuggestion.findOneAndUpdate(
    { _id: suggestion._id, status: "pending" },
    { $set: { status: "applied", decidedAt: new Date() } },
    { new: true }
  );
  if (!claimed) throw alreadyDecided((await AiSuggestion.findById(suggestion._id)).status);

  try {
    let saved;
    let changed = true;
    if (KINDS[suggestion.kind].target === "event") {
      // An AI food plan (#72) was made for a headcount: plan the menu for exactly that many people.
      const planFor = suggestion.kind === "food_plan" && suggestion.output && Number.isInteger(suggestion.output.headcount)
        ? suggestion.output.headcount
        : undefined;
      const result = await events.editEvent(event._id, { version: suggestion.eventVersion, ...suggestion.changes }, { note: APPLIED_NOTE, user, planFor });
      saved = result.event;
      changed = result.changes.length > 0;
    } else {
      const invitation = event.invitation;
      if (!invitation) {
        throw new ApiError(409, "INVITATION_NOT_SET_UP", "Set up the invitation first, then apply AI's suggestion.");
      }
      if (Object.entries(suggestion.changes).every(([field, value]) => (invitation[field] ?? null) === value)) {
        // Saving would only add an empty history entry, so nothing is saved.
        const current = await Event.findById(event._id);
        const data = events.withSummary(current);
        await closeBatch(claimed);
        return { suggestion: claimed, event: data, changed: false };
      }
      // The saved invitation as the editor would send it, with only AI's field changed.
      saved = await events.saveInvitation(event._id, {
        template: invitation.template,
        message: invitation.message,
        rsvpDeadline: invitation.rsvpDeadline.toISOString(),
        ...(invitation.coverImage ? { coverImage: invitation.coverImage } : {}),
        ...(invitation.palette ? { palette: invitation.palette } : {}),
        ...(invitation.font ? { font: invitation.font } : {}),
        ...suggestion.changes
      }, { note: APPLIED_NOTE, version: suggestion.eventVersion });
    }
    // Same as GET /api/events/:id, minus the raw invite token.
    const data = events.withSummary(saved);
    delete data.inviteToken;
    await closeBatch(claimed);
    return { suggestion: claimed, event: data, changed };
  } catch (error) {
    await AiSuggestion.updateOne({ _id: claimed._id, status: "applied" }, { $set: { status: "pending", decidedAt: null } });
    if (error.code === "EVENT_CHANGED") throw outdated();
    throw error;
  }
}

// Discards a pending suggestion. Nothing on the event changes.
async function discardSuggestion(id, user) {
  const suggestion = await findOwnSuggestion(id, user);
  const discarded = await AiSuggestion.findOneAndUpdate(
    { _id: suggestion._id, status: "pending" },
    { $set: { status: "discarded", decidedAt: new Date() } },
    { new: true }
  );
  if (!discarded) throw alreadyDecided((await AiSuggestion.findById(suggestion._id)).status);
  return discarded;
}

module.exports = {
  KINDS,
  checkChanges,
  createSuggestion,
  listSuggestions,
  findOwnSuggestion,
  applySuggestion,
  discardSuggestion,
  toPublic
};
