// AI invitation wording (#73): AI writes or improves the invitation text in the tone the host picks.
// The request options, the facts sent to Gemini, the prompt, and the check of its answer.
// The route is POST /api/events/:id/ai/invitation-wording (controllers/aiHelpController.js).
//
// The date, time and venue always come from the event: AI must write {date} and {venue}, which the
// app fills in when guests open the invitation, and its text may not contain a date or time of its
// own. Only the part of the day the event is really in (e.g. "evening") may be named.
const { requireObjectBody, rejectUnknownFields, readEnum } = require("./eventHelpers");
const { checkChanges } = require("./aiSuggestions");

const TONES = Object.freeze(["formal", "friendly", "festive"]);
const LANGUAGES = Object.freeze({ en: "English", bn: "Bangla" });
const PLACEHOLDERS = ["guest", "title", "date", "venue", "deadline"];
const REQUIRED_PLACEHOLDERS = ["date", "venue"];
const TITLE_MAX = 80;
const MESSAGE_MIN = 10;
const MESSAGE_MAX = 1000; // the whole invitation text, as in the manual form (models/Event.js)

// ---------- the request ----------
// { tone, language? } -> { tone, language }. language defaults to English.
function readWordingRequest(rawBody) {
  const body = rawBody === undefined ? {} : requireObjectBody(rawBody);
  rejectUnknownFields(body, ["tone", "language"]);
  const tone = readEnum(body, "tone", TONES, { required: true });
  const language = readEnum(body, "language", Object.keys(LANGUAGES)) || "en";
  return { tone, language };
}

// ---------- the part of the day ----------
const PARTS_OF_DAY = {
  morning: { en: ["morning"], bn: ["সকাল"] },
  afternoon: { en: ["afternoon"], bn: ["দুপুর", "বিকাল", "বিকেল"] },
  evening: { en: ["evening"], bn: ["সন্ধ্যা"] },
  night: { en: ["night"], bn: ["রাত"] }
};

// The part of the day the event starts in, in Dhaka time.
function partOfDay(date) {
  const hour = Number(new Date(date).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", hour: "2-digit", hourCycle: "h23" }));
  if (hour >= 5 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 21) return "evening";
  return "night";
}

// ---------- what Gemini is told ----------
// The event type, division and guest count, and the host's current text to improve. Never the title,
// the venue, the date, guest names or contacts: AI writes placeholders for those.
function wordingFacts(event, { tone, language }) {
  return {
    eventType: event.eventType,
    division: event.division,
    expectedGuests: event.guestCount,
    partOfDay: partOfDay(event.eventDate),
    tone,
    language: LANGUAGES[language],
    currentMessage: event.invitation ? event.invitation.message : null
  };
}

const TONE_HINTS = {
  formal: "polite and respectful, like a printed card",
  friendly: "warm and personal, like a note to friends",
  festive: "joyful and celebratory"
};

function wordingPrompt(facts) {
  const shape = {
    title: "Join us to celebrate!",
    message: "Dear {guest},\n\nWe would be delighted to have you at {title} on {date} at {venue}.\n\nPlease reply by {deadline}."
  };
  return [
    "You write invitation text for an event in Bangladesh.",
    `Event facts (JSON): ${JSON.stringify(facts)}`,
    `Write in ${facts.language}, in a ${facts.tone} tone (${TONE_HINTS[facts.tone]}).`,
    facts.currentMessage
      ? "Improve the host's currentMessage: keep what it says, make it read better in the tone asked for."
      : "Write a new invitation for this kind of event.",
    `Answer with JSON only, in this shape: ${JSON.stringify(shape)}`,
    "Rules:",
    `- title: one short line, at most ${TITLE_MAX} characters, no placeholders.`,
    "- message: the invitation itself. Use these placeholders exactly as written, in English, even in Bangla text:",
    "  {date} for the date and time and {venue} for the place (both required); {guest} for the guest's name,",
    "  {title} for the event's name and {deadline} for the reply deadline are optional. No other {placeholders}.",
    "- Never write a date, a day of the week, a month, a year, a clock time, or words like today or tomorrow.",
    `  The only time of day you may mention is "${facts.partOfDay}". Never name a place: {venue} is the place.`,
    `- title and message together must be at most ${MESSAGE_MAX - 2} characters. Plain text only, no HTML or markdown.`
  ].join("\n");
}

// ---------- checking the answer ----------
const BANGLA_DIGITS = "০১২৩৪৫৬৭৮৯";
const toAsciiDigits = (text) => text.replace(/[০-৯]/g, (d) => String(BANGLA_DIGITS.indexOf(d)));
const englishWord = (words) => new RegExp(`\\b(${words.join("|")})\\b`, "i");
// Bangla has no \b: a whole word, with no letter or vowel sign right before or after it. With
// `endings`, the usual case endings may follow (রাতে, সন্ধ্যায়, আজকের, মার্চের); without, only the word itself.
const BANGLA_ENDINGS = "(?:ে|ের|র|য়|য়ে|কে|কের|এ)?";
const banglaWord = (words, { endings = true } = {}) =>
  // NFC, like the text checked: য় may be typed as one letter or as য + nukta.
  new RegExp(`(?<![\\p{L}\\p{M}])(${words.join("|")})${endings ? BANGLA_ENDINGS : ""}(?![\\p{L}\\p{M}])`.normalize("NFC"), "u");

const MONTHS = ["january", "february", "april", "june", "july", "august", "september", "october", "november", "december",
  "jan", "feb", "apr", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec"];
const WEEKDAYS = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"];
const RELATIVE_DAYS = ["today", "tonight", "tomorrow", "yesterday", "tonite"];
const BANGLA_MONTHS = ["জানুয়ারি", "ফেব্রুয়ারি", "মার্চ", "এপ্রিল", "জুন", "জুলাই", "আগস্ট", "সেপ্টেম্বর", "অক্টোবর", "নভেম্বর", "ডিসেম্বর",
  "বৈশাখ", "জ্যৈষ্ঠ", "আষাঢ়", "শ্রাবণ", "ভাদ্র", "আশ্বিন", "কার্তিক", "অগ্রহায়ণ", "পৌষ", "মাঘ", "ফাল্গুন", "চৈত্র"];
const BANGLA_WEEKDAYS = ["শনিবার", "রবিবার", "সোমবার", "মঙ্গলবার", "বুধবার", "বৃহস্পতিবার", "শুক্রবার"];
const BANGLA_RELATIVE_DAYS = ["আজ", "আগামীকাল", "আগামী কাল", "গতকাল"];

// Ways a text can give a date or time of its own. Each is [pattern, what it is].
const DATE_OR_TIME = [
  [/\d{1,2}\s*[:.]\s*\d{2}/, "a clock time"],
  [/\d\s*(am|pm|a\.m\.|p\.m\.)/i, "a clock time"],
  [englishWord(["o'clock", "oclock", "midnight", "noon", "midday"]), "a time"],
  [/\d{1,2}\s*[/-]\s*\d{1,2}/, "a date"],
  [/\b(19|20)\d{2}\b/, "a year"],
  // "the 12th" or "12th of", but not "50th anniversary".
  [/\bon\s+the\s+\d{1,2}(st|nd|rd|th)\b|\b\d{1,2}(st|nd|rd|th)\s+of\b/i, "a date"],
  [englishWord(MONTHS), "a month"],
  // "May" and "March" are also everyday words: only next to a number.
  [/\b(may|march)\s+\d|\d\s*(st|nd|rd|th)?\s+(of\s+)?(may|march)\b/i, "a month"],
  [englishWord(WEEKDAYS), "a day of the week"],
  [englishWord(RELATIVE_DAYS), "a day"],
  [/\d\s*টা/u, "a clock time"],
  [banglaWord(["মে"], { endings: false }), "a month"], // not মেয়ে
  [banglaWord(BANGLA_MONTHS), "a month"],
  [banglaWord(BANGLA_WEEKDAYS), "a day of the week"],
  [banglaWord(BANGLA_RELATIVE_DAYS), "a day"]
];

// What in `text` gives a date or time AI made up, or null. Placeholders are left out first.
// `part`: the event's real part of the day, which may be named.
function inventedDateOrTime(text, part) {
  const plain = toAsciiDigits(text.normalize("NFC").replace(/\{(\w+)\}/g, " "));
  for (const [pattern, what] of DATE_OR_TIME) {
    const match = plain.match(pattern);
    if (match) return `${what} ("${match[0].trim()}")`;
  }
  for (const [name, words] of Object.entries(PARTS_OF_DAY)) {
    if (name === part) continue;
    const match = plain.match(englishWord(words.en)) || plain.match(banglaWord(words.bn));
    if (match) return `the ${name} ("${match[0].trim()}"), but the event is in the ${part}`;
  }
  return null;
}

const text = (v) => (typeof v === "string" ? v.trim() : "");

// The invitation text applying the suggestion saves: the title as the first line, then the message.
const invitationText = (title, message) => `${title}\n\n${message}`;

// Checks Gemini's answer. Returns { wording: { title, message, text } } or { problem }.
function parseWording(json, { part }) {
  if (json === null || typeof json !== "object" || Array.isArray(json)) return { problem: "the answer must be an object" };
  const title = text(json.title).replace(/\s+/g, " ");
  const message = text(json.message).replace(/\r\n?/g, "\n").replace(/\n{3,}/g, "\n\n");
  if (title.length < 3 || title.length > TITLE_MAX) return { problem: `title must be 3 to ${TITLE_MAX} characters` };
  if (/[{}]/.test(title)) return { problem: "title can't have placeholders" };
  if (message.length < MESSAGE_MIN) return { problem: "message is too short" };
  const full = invitationText(title, message);
  if (full.length > MESSAGE_MAX) return { problem: `title and message are ${full.length} characters, more than ${MESSAGE_MAX}` };
  if (/<\/?[a-z][^>]*>|\*\*|^#+\s/im.test(full)) return { problem: "the text has HTML or markdown" };

  const used = [...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]);
  const unknown = used.find((p) => !PLACEHOLDERS.includes(p));
  if (unknown) return { problem: `unknown placeholder {${unknown}}` };
  const missing = REQUIRED_PLACEHOLDERS.find((p) => !used.includes(p));
  if (missing) return { problem: `message must use {${missing}}` };

  const invented = inventedDateOrTime(full, part);
  if (invented) return { problem: `the text gives ${invented}; the date and time must come from the event` };

  // The same rules as the invitation editor.
  const problem = checkChanges("wording", { message: full });
  if (problem) return { problem };
  return { wording: { title, message, text: full } };
}

module.exports = {
  TONES,
  LANGUAGES,
  readWordingRequest,
  partOfDay,
  wordingFacts,
  wordingPrompt,
  inventedDateOrTime,
  invitationText,
  parseWording
};
