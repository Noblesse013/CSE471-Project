// The ONE way to ask Gemini for anything (#68). Every AI feature (#71 budgets, #72 food plans,
// #73 invitation wording, #74 designs) calls askGemini, which also counts the user's AI requests.
//
//   const { askGemini } = require("../utils/gemini");
//   const { answer, usage } = await askGemini(req.user, "budget", prompt, {
//     event: event._id,
//     check: (json) => (Array.isArray(json.options) ? null : "options must be a list")
//   });
//
// Rules:
// - The prompt asks for JSON, and `check` must reject any answer of the wrong shape (return a
//   message). A wrong shape is an error, never data: AI output can be wrong.
// - Put only what the prompt needs in it (event type, guest count, menu, budget). Never guest
//   names, emails or phone numbers.
// - GEMINI_API_KEY stays on the server. It is sent in a header, never in a URL or to the browser.
// - Tests never call the real Gemini: replace gemini.callGemini (see tests/gemini.test.js).
// - A recording or photo can go with the prompt: askGemini(user, kind, prompt, { file: { mimeType, data } }),
//   where data is a Buffer. It is sent to Gemini inline and never stored or logged.
const AiRequest = require("../models/AiRequest");
const { ApiError } = require("./apiResponse");
const planCheck = require("./planCheck");

const DEFAULT_MODEL = "gemini-2.5-flash";
const DEFAULT_TIMEOUT_MS = 20000;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000; // Bangladesh is UTC+6 all year (no daylight saving)

// AI requests a user may make each month come from their plan (Starter 10, Plus 30, Pro 60,
// Enterprise 100) through utils/planCheck.js, which uses the shared plan check (#76) once it is merged.
const STARTER_AI_REQUESTS_PER_MONTH = planCheck.STARTER.limits.aiRequestsPerMonth;
function aiLimit(user, used) {
  return planCheck.checkLimit(user, "aiRequestsPerMonth", used);
}

// The Dhaka calendar month `now` falls in: when it started, and the date the next one starts.
function dhakaMonth(now = new Date()) {
  const local = new Date(now.getTime() + DHAKA_OFFSET_MS);
  const year = local.getUTCFullYear();
  const month = local.getUTCMonth();
  const start = new Date(Date.UTC(year, month, 1) - DHAKA_OFFSET_MS);
  const next = new Date(Date.UTC(year, month + 1, 1));
  return { start, resetsOn: next.toISOString().slice(0, 10) };
}

// Requests that count this month: the ones that worked, and the ones still running.
function countThisMonth(userId, now = new Date()) {
  return AiRequest.countDocuments({ user: userId, ok: { $ne: false }, createdAt: { $gte: dhakaMonth(now).start } });
}

// GET /api/ai/usage: { used, limit, resetsOn }.
async function aiUsage(user, now = new Date()) {
  const used = await countThisMonth(user._id, now);
  const { limit } = await aiLimit(user, used);
  return { used, limit, resetsOn: dhakaMonth(now).resetsOn };
}

function limitReached(limit, resetsOn) {
  const day = new Date(`${resetsOn}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "long", timeZone: "UTC" });
  return new ApiError(403, "PLAN_LIMIT_REACHED",
    `You've used all ${limit} AI requests in your plan this month. They reset on ${day}. Upgrade your plan for more.`);
}

// Sends one prompt to Gemini, with an optional file ({ mimeType, data: Buffer }) before it, and
// returns the text of its answer. Throws on any failure.
// Replaced in tests, so it is called as module.exports.callGemini.
async function callGemini(prompt, { file = null } = {}) {
  const key = process.env.GEMINI_API_KEY;
  const model = process.env.GEMINI_MODEL || DEFAULT_MODEL;
  const timeout = Number(process.env.GEMINI_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS;
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": key },
    body: JSON.stringify({
      contents: [{ role: "user", parts: [...(file ? [fileToPart(file)] : []), { text: prompt }] }],
      generationConfig: { responseMimeType: "application/json" }
    }),
    signal: AbortSignal.timeout(timeout)
  });
  if (!res.ok) throw new Error(`Gemini answered ${res.status}`);
  const body = await res.json();
  const parts = body && body.candidates && body.candidates[0] && body.candidates[0].content && body.candidates[0].content.parts;
  const text = Array.isArray(parts) ? parts.map((p) => p.text || "").join("") : "";
  if (!text) throw new Error("Gemini gave an empty answer");
  return text;
}

// A file as Gemini reads it: inline, base64. (Gemini takes up to about 20 MB inline; our uploads are far smaller.)
function fileToPart(file) {
  if (!file || typeof file.mimeType !== "string" || !Buffer.isBuffer(file.data) || !file.data.length) {
    throw new Error("callGemini: file must be { mimeType, data: Buffer }");
  }
  return { inline_data: { mime_type: file.mimeType, data: file.data.toString("base64") } };
}

// Asks Gemini on behalf of `user` and returns { answer (the checked JSON), usage }.
//   kind:  one of AiRequest.AI_KINDS
//   event: the event the request is about (optional)
//   check: (json) => null if the answer is usable, otherwise a message saying what's wrong
//   file:  a recording or photo to send with the prompt: { mimeType, data: Buffer } (optional)
async function askGemini(user, kind, prompt, { event = null, check, file = null } = {}) {
  if (!AiRequest.AI_KINDS.includes(kind)) throw new Error(`askGemini: unknown kind "${kind}"`);
  if (typeof check !== "function") throw new Error("askGemini: pass a check(json) function for the answer");
  if (!process.env.GEMINI_API_KEY) {
    throw new ApiError(503, "AI_NOT_SET_UP", "AI help isn't set up on this server (GEMINI_API_KEY is missing).");
  }

  const now = new Date();
  const { resetsOn } = dhakaMonth(now);
  const { allowed, limit } = await aiLimit(user, await countThisMonth(user._id, now));
  if (!allowed) throw limitReached(limit, resetsOn);

  // Hold a place first, then count again, so two requests at once can't both take the last one.
  const request = await AiRequest.create({ user: user._id, kind, event });
  const used = await countThisMonth(user._id, now);
  if (used > limit) {
    await AiRequest.deleteOne({ _id: request._id });
    throw limitReached(limit, resetsOn);
  }

  const failed = async (status, code, message) => {
    await AiRequest.updateOne({ _id: request._id }, { $set: { ok: false, errorCode: code } });
    return new ApiError(status, code, `${message} This didn't use one of your AI requests.`);
  };

  let text;
  try {
    text = await module.exports.callGemini(prompt, file ? { file } : undefined);
  } catch (error) {
    console.error("Gemini call failed:", error.message);
    throw await failed(502, "AI_UNAVAILABLE", "AI help isn't answering right now. Please try again in a minute.");
  }

  let answer;
  let problem;
  try {
    answer = JSON.parse(text);
    problem = answer && typeof answer === "object" ? check(answer) : "the answer isn't a JSON object";
  } catch (error) {
    problem = error.message;
  }
  if (problem) {
    console.error(`Gemini gave an unusable ${kind} answer:`, problem);
    throw await failed(502, "AI_BAD_ANSWER", "AI gave an answer we couldn't use. Please try again.");
  }

  await AiRequest.updateOne({ _id: request._id }, { $set: { ok: true } });
  return { answer, usage: { used, limit, resetsOn } };
}

module.exports = { askGemini, aiUsage, callGemini, fileToPart, dhakaMonth, STARTER_AI_REQUESTS_PER_MONTH };
