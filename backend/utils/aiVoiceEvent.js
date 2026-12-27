// Speak your event: a host describes a new event out loud, in Bangla, English or both ("দুইশো জন,
// চট্টগ্রামে গায়ে হলুদ, তিন লাখ টাকা বাজেট"), and Gemini turns the recording into values for the
// create-event form. The route is POST /api/ai/event-from-voice (controllers/aiController.js).
//
// Nothing is saved: the host sees the values, picks the ones to use, and saves the form as usual.
// The recording goes to Gemini and nowhere else. It is never stored or logged.
//
// The browser sends a WAV file (16 kHz mono, made from its recording in lib/voiceRecorder.js),
// because WAV is a format Gemini officially reads and its header says exactly how long it is.
const { EVENT_TYPES, DIVISIONS } = require("../models/Event");
const { DIETARY_TAGS } = require("./dietaryTags");
const { isValidDateString, todayInDhaka } = require("./availability");
const { ApiError } = require("./apiResponse");

const MAX_SECONDS = 60;
// 60 s of 16 kHz mono 16-bit is 1.9 MB. A little room for a browser that records at a higher rate.
const MAX_AUDIO_BYTES = 3 * 1024 * 1024;
const MIN_SECONDS = 1;
const MAX_GUESTS = 5000;
const MAX_BUDGET = 1e9;
const TITLE = { min: 3, max: 120 };
const VENUE = { min: 3, max: 200 };
const TRANSCRIPT_MAX = 2000;

// ---------- the recording ----------
// How long a WAV file plays, read from its header. null when the bytes aren't a PCM WAV file.
function wavSeconds(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 44) return null;
  if (buffer.toString("latin1", 0, 4) !== "RIFF" || buffer.toString("latin1", 8, 12) !== "WAVE") return null;
  let byteRate = 0;
  let offset = 12;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("latin1", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      if (body + 16 > buffer.length) return null;
      const format = buffer.readUInt16LE(body);
      const channels = buffer.readUInt16LE(body + 2);
      const sampleRate = buffer.readUInt32LE(body + 4);
      byteRate = buffer.readUInt32LE(body + 8);
      // 1 = plain PCM, 0xFFFE = PCM with extra format details. Anything else is a compressed WAV.
      if (![1, 0xfffe].includes(format) || channels < 1 || channels > 2 || sampleRate < 8000 || sampleRate > 48000 || !byteRate) return null;
    } else if (id === "data") {
      if (!byteRate) return null;
      // A recording cut short still plays up to where it stops.
      const bytes = Math.min(size, buffer.length - body);
      return bytes / byteRate;
    }
    offset = body + size + (size % 2); // chunks are padded to an even length
  }
  return null;
}

// The uploaded recording, checked before Gemini is asked, so a bad file doesn't use an AI request.
// -> { mimeType, data } for askGemini.
function readRecording(file) {
  if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length) {
    throw new ApiError(400, "FILE_REQUIRED", "Record your event first, then send it.");
  }
  const seconds = wavSeconds(file.buffer);
  if (seconds === null) {
    throw new ApiError(400, "FILE_TYPE_NOT_ALLOWED", "The recording must be a WAV file. Record it again on this page.");
  }
  if (seconds < MIN_SECONDS) {
    throw new ApiError(400, "RECORDING_TOO_SHORT", "That recording is too short. Hold on a little longer and say the details of your event.");
  }
  if (seconds > MAX_SECONDS + 1) {
    throw new ApiError(400, "RECORDING_TOO_LONG", `Keep the recording under ${MAX_SECONDS} seconds.`);
  }
  return { mimeType: "audio/wav", data: file.buffer };
}

// ---------- what Gemini is told ----------
// Today in Dhaka, with its weekday, so "next Friday" or "১৫ই মার্চ" can be worked out.
function todayFacts(now = new Date()) {
  const date = todayInDhaka(now);
  const weekday = new Date(`${date}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" });
  return { date, weekday };
}

function voiceEventPrompt(now = new Date()) {
  const today = todayFacts(now);
  return [
    "You help a host in Bangladesh create an event on Utshob, an event planning app.",
    "The audio is the host describing their event, in Bangla, English or a mix of both.",
    `Today is ${today.weekday}, ${today.date} in Dhaka.`,
    "",
    "Write down what they said, then fill in only what they actually said. Use null for anything they didn't say. Never guess.",
    "Answer with JSON only, in exactly this shape:",
    "{",
    '  "transcript": "what was said, in the language it was said in",',
    '  "title": "a short name for the event, in the language the host used, or null",',
    `  "eventType": one of ${JSON.stringify(EVENT_TYPES)} or null,`,
    '  "eventDate": "YYYY-MM-DD" or null,',
    '  "eventTime": "HH:mm" (24-hour, Dhaka time) or null,',
    `  "division": one of ${JSON.stringify(DIVISIONS)} or null,`,
    '  "venue": "the hall, place or address they named, or null",',
    '  "guestCount": a whole number of guests or null,',
    '  "budget": the total budget in taka as a number, or null,',
    `  "dietaryTags": a list taken only from ${JSON.stringify(DIETARY_TAGS)} (empty if none were mentioned)`,
    "}",
    "",
    "Rules:",
    "- Numbers may be spoken in Bangla or English words or digits. 1 lakh (লাখ, লক্ষ) = 100000 taka; 1 crore (কোটি) = 10000000 taka; \"3 lakh\" = 300000; \"দেড় লাখ\" = 150000; \"আড়াই হাজার\" = 2500.",
    "- eventType: wedding for any wedding function (gaye holud, mehendi, akd, holud, biye, walima, reception, engagement);",
    "  birthday for birthdays; corporate for office, company or business events; religious for milad, iftar, eid, aqiqah, puja or other religious gatherings;",
    "  community for melas, festivals, reunions, Pohela Boishakh and neighbourhood events; other for anything else.",
    "- division: the division the city or district they named is in (Chattogram for Chattogram city or Cox's Bazar; Dhaka for Gazipur or Narayanganj; Sylhet for Sylhet).",
    "- venue: only a place they named (a hall, hotel, home or address). A city alone is a division, not a venue.",
    "- title: in the same language the host spoke (English speech gets an English title). If they gave no name, build one from what they said, e.g. \"Gaye Holud, Chattogram\" or, for Bangla speech, \"গায়ে হলুদ, চট্টগ্রাম\". null if they said nothing about the event at all.",
    "- eventDate: a date in the future. A day without a year is the next time that day comes. Words like \"next Friday\" count from today.",
    "- If the audio has no speech, or nothing about an event, set every field to null and transcript to what you heard (or \"\")."
  ].join("\n");
}

// ---------- Gemini's answer ----------
const cleanText = (value, { min, max }) => {
  if (typeof value !== "string") return null;
  const text = value.replace(/\s+/g, " ").trim();
  return text.length >= min && text.length <= max ? text : null;
};
const wholeNumber = (value, min, max) => {
  const number = typeof value === "string" && /^\s*\d+(\.\d+)?\s*$/.test(value) ? Number(value) : value;
  return typeof number === "number" && Number.isFinite(number) && number >= min && number <= max ? Math.round(number) : null;
};

// Checks the shape of Gemini's answer and keeps only the values the form would accept. A value
// that is wrong is dropped (the host fills it in), never fixed up: AI output can be wrong.
// -> { problem } when the answer can't be used at all, otherwise { result }.
function parseVoiceEvent(json, now = new Date()) {
  if (typeof json.transcript !== "string") return { problem: "transcript must be text" };
  const result = {
    transcript: json.transcript.trim().slice(0, TRANSCRIPT_MAX),
    title: cleanText(json.title, TITLE),
    eventType: EVENT_TYPES.includes(json.eventType) ? json.eventType : null,
    eventDate: null,
    eventTime: null,
    division: DIVISIONS.includes(json.division) ? json.division : null,
    venue: cleanText(json.venue, VENUE),
    guestCount: wholeNumber(json.guestCount, 1, MAX_GUESTS),
    budget: wholeNumber(json.budget, 0, MAX_BUDGET),
    dietaryTags: Array.isArray(json.dietaryTags) ? [...new Set(json.dietaryTags.filter((tag) => DIETARY_TAGS.includes(tag)))] : []
  };
  // A day that has already passed is dropped; today is kept (the host may mean later today).
  if (isValidDateString(json.eventDate) && json.eventDate >= todayInDhaka(now)) {
    result.eventDate = json.eventDate;
    if (typeof json.eventTime === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(json.eventTime)) result.eventTime = json.eventTime;
  }
  return { result };
}

// The fields the answer filled, for "AI found 6 details".
function foundFields(result) {
  return Object.entries(result)
    .filter(([key, value]) => key !== "transcript" && (Array.isArray(value) ? value.length > 0 : value !== null))
    .map(([key]) => key);
}

module.exports = {
  MAX_SECONDS,
  MAX_AUDIO_BYTES,
  wavSeconds,
  readRecording,
  voiceEventPrompt,
  parseVoiceEvent,
  foundFields
};
