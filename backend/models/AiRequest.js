const mongoose = require("mongoose");

// One call to Gemini (#68), logged so each user's AI requests can be counted per month.
// Create these only through utils/gemini.js.
//
// ok: null while the call is running, true when it worked, false when Gemini failed or gave an
// answer we couldn't use. Running and successful calls count toward the monthly limit; failed ones don't.
// voice_event: a host's spoken description of a new event, turned into form values (no event yet).
const AI_KINDS = Object.freeze(["budget", "food_plan", "wording", "template", "voice_event"]);

const aiRequestSchema = new mongoose.Schema({
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  kind: { type: String, enum: AI_KINDS, required: true },
  event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", default: null },
  ok: { type: Boolean, default: null },
  // Why a failed call failed (AI_UNAVAILABLE, AI_BAD_ANSWER), for debugging. Never the prompt or the answer.
  errorCode: { type: String, default: null }
}, { timestamps: { createdAt: true, updatedAt: false } });

// Counting a user's requests this month.
aiRequestSchema.index({ user: 1, createdAt: -1 });

const AiRequest = mongoose.model("AiRequest", aiRequestSchema);
AiRequest.AI_KINDS = AI_KINDS;

module.exports = AiRequest;
