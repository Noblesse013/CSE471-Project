const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const gemini = require("../utils/gemini");
const voice = require("../utils/aiVoiceEvent");
const AiRequest = require("../models/AiRequest");
const aiRoutes = require("../routes/api/aiRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const { todayInDhaka, addDays } = require("../utils/availability");

// Speak your event: POST /api/ai/event-from-voice. Gemini itself is never called: gemini.callGemini
// is replaced in every test, and only the request it would have sent is checked.

function buildApp() {
  const app = express();
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/ai", aiRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f000000000000000000011", name: "Voice Host", role: "host", status: "active" };
const DONOR = { _id: "64f000000000000000000012", name: "Donor", role: "donor", status: "active" };

// A silent PCM WAV file of `seconds` (16 kHz mono 16-bit, like the browser makes).
function wav(seconds, { sampleRate = 16000, format = 1 } = {}) {
  const dataBytes = Math.round(seconds * sampleRate) * 2;
  const buffer = Buffer.alloc(44 + dataBytes);
  buffer.write("RIFF", 0, "latin1");
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8, "latin1");
  buffer.write("fmt ", 12, "latin1");
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(format, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36, "latin1");
  buffer.writeUInt32LE(dataBytes, 40);
  return buffer;
}

const future = addDays(todayInDhaka(), 40);
const GOOD = {
  transcript: "দুইশো জন, চট্টগ্রামে গায়ে হলুদ, তিন লাখ টাকা বাজেট, ১৫ তারিখ সন্ধ্যা সাতটায়, হোটেল আগ্রাবাদে",
  title: "গায়ে হলুদ, চট্টগ্রাম",
  eventType: "wedding",
  eventDate: future,
  eventTime: "19:00",
  division: "Chattogram",
  venue: "Hotel Agrabad",
  guestCount: 200,
  budget: 300000,
  dietaryTags: ["halal"]
};

const realCallGemini = gemini.callGemini;
const realFetch = global.fetch;
let calls;
function geminiAnswers(answer, error) {
  gemini.callGemini = async (prompt, options) => {
    calls.push({ prompt, options });
    if (error) throw error;
    return typeof answer === "string" ? answer : JSON.stringify(answer);
  };
}

let mongod;
let server;
let base;
let savedKey;

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_voice_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  savedKey = process.env.GEMINI_API_KEY;
});

after(async () => {
  gemini.callGemini = realCallGemini;
  global.fetch = realFetch;
  if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = savedKey;
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await AiRequest.deleteMany({});
  calls = [];
  process.env.GEMINI_API_KEY = "test-key";
  geminiAnswers(GOOD);
});

async function send(file, { user = HOST, name = "event.wav", type = "audio/wav", field = "audio" } = {}) {
  const form = new FormData();
  if (file) form.append(field, new Blob([file], { type }), name);
  const res = await realFetch(`${base}/api/ai/event-from-voice`, {
    method: "POST",
    headers: user ? { "X-Test-User": JSON.stringify(user) } : {},
    body: form
  });
  return { status: res.status, body: await res.json() };
}

describe("the recording", () => {
  test("wavSeconds reads the length from the header, and refuses anything that isn't PCM WAV", () => {
    assert.equal(voice.wavSeconds(wav(12)), 12);
    assert.equal(voice.wavSeconds(wav(2, { sampleRate: 48000 })), 2);
    assert.equal(voice.wavSeconds(wav(3, { format: 85 })), null); // an MP3 inside a WAV
    assert.equal(voice.wavSeconds(Buffer.from("OggS".padEnd(64, "\0"), "latin1")), null);
    assert.equal(voice.wavSeconds(Buffer.alloc(10)), null);
    // Cut short: it plays up to where the bytes stop.
    assert.equal(voice.wavSeconds(wav(10).subarray(0, 44 + 32000)), 1);
  });

  test("no recording, not a WAV, too short or too long: 400, and Gemini isn't asked", async () => {
    const cases = [
      [null, "FILE_REQUIRED"],
      [Buffer.from("%PDF-1.7 not audio at all, just some bytes here"), "FILE_TYPE_NOT_ALLOWED"],
      [wav(0.4), "RECORDING_TOO_SHORT"],
      [wav(70, { sampleRate: 8000 }), "RECORDING_TOO_LONG"]
    ];
    for (const [file, code] of cases) {
      const { status, body } = await send(file);
      assert.equal(status, 400, code);
      assert.equal(body.error.code, code);
    }
    assert.equal(calls.length, 0);
    assert.equal(await AiRequest.countDocuments(), 0);
  });

  test("a file over 3 MB is refused before it is read", async () => {
    const { status, body } = await send(wav(100));
    assert.equal(status, 413);
    assert.equal(body.error.code, "FILE_TOO_LARGE");
    assert.equal(calls.length, 0);
  });
});

describe("POST /api/ai/event-from-voice", () => {
  test("hosts only", async () => {
    assert.equal((await send(wav(3), { user: null })).status, 401);
    assert.equal((await send(wav(3), { user: DONOR })).status, 403);
    assert.equal(calls.length, 0);
  });

  test("sends the recording to Gemini with the prompt and returns the form values, saving nothing else", async () => {
    const recording = wav(5);
    const { status, body } = await send(recording);
    assert.equal(status, 200);
    assert.equal(body.data.transcript, GOOD.transcript);
    const { transcript, ...fields } = GOOD;
    assert.deepEqual(body.data.fields, fields);
    assert.deepEqual(body.data.found.sort(), Object.keys(fields).sort());
    assert.equal(body.data.usage.used, 1);
    assert.match(body.message, /Pick the details/);

    assert.equal(calls.length, 1);
    const { prompt, options } = calls[0];
    assert.equal(options.file.mimeType, "audio/wav");
    assert.ok(options.file.data.equals(recording));
    assert.match(prompt, new RegExp(`Today is \\w+, ${todayInDhaka()} in Dhaka`));
    assert.match(prompt, /1 lakh .* = 100000/);
    assert.match(prompt, /"wedding"/);

    const logged = await AiRequest.findOne().lean();
    assert.equal(logged.kind, "voice_event");
    assert.equal(logged.ok, true);
    assert.equal(logged.event, null);
  });

  test("values the form wouldn't accept are dropped, not fixed", async () => {
    geminiAnswers({
      transcript: "a party somewhere",
      title: "ab",
      eventType: "party",
      eventDate: addDays(todayInDhaka(), -3),
      eventTime: "19:00",
      division: "Cox's Bazar",
      venue: "  Sea Pearl   Resort ",
      guestCount: 0,
      budget: -5,
      dietaryTags: ["keto", "vegan", "vegan"]
    });
    const { status, body } = await send(wav(4));
    assert.equal(status, 200);
    assert.deepEqual(body.data.fields, {
      title: null, eventType: null, eventDate: null, eventTime: null, division: null,
      venue: "Sea Pearl Resort", guestCount: null, budget: null, dietaryTags: ["vegan"]
    });
    assert.deepEqual(body.data.found.sort(), ["dietaryTags", "venue"]);
  });

  test("numbers written as text are read; a bad time is dropped but the date kept", async () => {
    geminiAnswers({ ...GOOD, guestCount: "150", budget: "250000.4", eventTime: "7pm" });
    const { body } = await send(wav(4));
    assert.equal(body.data.fields.guestCount, 150);
    assert.equal(body.data.fields.budget, 250000);
    assert.equal(body.data.fields.eventDate, future);
    assert.equal(body.data.fields.eventTime, null);
  });

  test("a recording with nothing about an event: no fields, a message to try again, and it counts", async () => {
    geminiAnswers({ transcript: "", title: null, eventType: null, eventDate: null, eventTime: null, division: null, venue: null, guestCount: null, budget: null, dietaryTags: [] });
    const { status, body } = await send(wav(2));
    assert.equal(status, 200);
    assert.deepEqual(body.data.found, []);
    assert.match(body.message, /couldn't find any event details/);
    assert.equal(body.data.usage.used, 1);
  });

  test("an answer of the wrong shape is an error and doesn't count", async () => {
    geminiAnswers({ title: "No transcript" });
    const { status, body } = await send(wav(3));
    assert.equal(status, 502);
    assert.equal(body.error.code, "AI_BAD_ANSWER");
    assert.equal((await gemini.aiUsage(HOST)).used, 0);
  });

  test("Gemini down: 502 AI_UNAVAILABLE", async () => {
    geminiAnswers(null, new Error("timeout"));
    const { status, body } = await send(wav(3));
    assert.equal(status, 502);
    assert.equal(body.error.code, "AI_UNAVAILABLE");
  });

  test("the plan's monthly AI limit applies", async () => {
    const limit = gemini.STARTER_AI_REQUESTS_PER_MONTH;
    await AiRequest.insertMany(Array.from({ length: limit }, () => ({ user: HOST._id, kind: "budget", ok: true })));
    const { status, body } = await send(wav(3));
    assert.equal(status, 403);
    assert.equal(body.error.code, "PLAN_LIMIT_REACHED");
    assert.equal(calls.length, 0);
  });
});

describe("callGemini with a file", () => {
  test("puts the file inline, before the prompt", async () => {
    gemini.callGemini = realCallGemini;
    let sent;
    global.fetch = async (url, options) => {
      sent = JSON.parse(options.body);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{}" }] } }] }), { status: 200 });
    };
    try {
      await gemini.callGemini("Describe it.", { file: { mimeType: "audio/wav", data: Buffer.from("RIFF") } });
    } finally {
      global.fetch = realFetch;
    }
    assert.deepEqual(sent.contents[0].parts, [
      { inline_data: { mime_type: "audio/wav", data: Buffer.from("RIFF").toString("base64") } },
      { text: "Describe it." }
    ]);
    assert.throws(() => gemini.fileToPart({ mimeType: "audio/wav", data: "not a buffer" }), /file must be/);
  });
});
