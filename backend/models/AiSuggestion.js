const mongoose = require("mongoose");

// A change AI suggested for an event (#69). Nothing changes until the host applies it.
// Create these only with utils/aiSuggestions.js (createSuggestion).
//
// status: pending -> applied, or pending -> discarded. Applied and discarded are final.
const SUGGESTION_STATUSES = Object.freeze(["pending", "applied", "discarded"]);

const aiSuggestionSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
  kind: { type: String, enum: ["budget", "food_plan", "wording", "template"], required: true },
  // What was sent to AI (the event facts, never guest names or contacts) and its checked answer.
  input: { type: mongoose.Schema.Types.Mixed, default: null },
  output: { type: mongoose.Schema.Types.Mixed, default: null },
  // The fields applying would set, e.g. { budget: 90000 }, and their values when it was made.
  changes: { type: mongoose.Schema.Types.Mixed, required: true },
  before: { type: mongoose.Schema.Types.Mixed, required: true },
  // AI's short reason, shown in the review box.
  note: { type: String, trim: true, maxlength: 500, default: "" },
  // The event's __v when the suggestion was made. Applying is refused once the event has changed.
  eventVersion: { type: Number, required: true },
  status: { type: String, enum: SUGGESTION_STATUSES, default: "pending" },
  // Suggestions offered side by side as one choice (e.g. the budget options of #71) share a batch.
  // Applying one discards the others in its batch.
  batch: { type: String, default: null },
  decidedAt: { type: Date, default: null }
}, { timestamps: { createdAt: true, updatedAt: false }, minimize: false });

aiSuggestionSchema.index({ event: 1, status: 1, createdAt: -1 });
aiSuggestionSchema.index({ batch: 1 }, { partialFilterExpression: { batch: { $type: "string" } } });

const AiSuggestion = mongoose.model("AiSuggestion", aiSuggestionSchema);
AiSuggestion.SUGGESTION_STATUSES = SUGGESTION_STATUSES;

module.exports = AiSuggestion;
