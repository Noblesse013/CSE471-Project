const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const AiRequest = require("../models/AiRequest");
const AiSuggestion = require("../models/AiSuggestion");
const eventRoutes = require("../routes/api/eventRoutes");
const aiRoutes = require("../routes/api/aiRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const gemini = require("../utils/gemini");
const { parseWording, inventedDateOrTime, partOfDay } = require("../utils/aiWording");
const { renderInvitation } = require("../controllers/eventController");
const { usePlans, restorePlans } = require("./helpers/plans");

// #73: AI writes the invitation text in a tone the host picks. The date, time and venue always come
// from the event. Gemini is never called: gemini.callGemini is replaced in every test.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/events", eventRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f700000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f700000000000000000002", name: "Other Host", role: "host", status: "active" };
const DAY = 24 * 60 * 60 * 1000;

let mongod;
let server;
let base;
let prompts;
const realCallGemini = gemini.callGemini;
const savedKey = process.env.GEMINI_API_KEY;

async function api(method, path, body, user = HOST) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}
const code = (res) => res.body && res.body.error && res.body.error.code;

function geminiAnswers(answer) {
  gemini.callGemini = async (prompt) => {
    prompts.push(prompt);
    return typeof answer === "string" ? answer : JSON.stringify(answer);
  };
}

const FESTIVE = {
  title: "Let's celebrate together!",
  message: "Dear {guest},\n\nYou're invited to {title} on {date} at {venue}. Come hungry and ready to dance this evening!\n\nPlease reply by {deadline}."
};
const BANGLA = {
  title: "আমাদের আনন্দে যোগ দিন",
  message: "প্রিয় {guest},\n\n{date} তারিখে {venue}-এ {title} অনুষ্ঠানে আপনাকে সন্ধ্যায় আমন্ত্রণ জানাই।\n\n{deadline}-এর মধ্যে জানাবেন।"
};

// 13:00 UTC is 7 pm in Dhaka: an evening event.
function eveningIn(days) {
  const date = new Date(Date.now() + days * DAY);
  date.setUTCHours(13, 0, 0, 0);
  return date;
}

let event;
async function newEvent(owner = HOST, fields = {}) {
  const eventDate = eveningIn(30);
  return Event.create({
    owner: owner._id,
    title: "Rafi & Nabila Wedding",
    eventType: "wedding",
    eventDate,
    division: "Dhaka",
    venue: "Gulshan Club, Dhaka",
    guestCount: 150,
    budget: 100000,
    organizers: ["Rafi Ahmed"],
    invitation: {
      template: "classic",
      message: "Dear {guest}, please come to {title} on {date} at {venue}.",
      rsvpDeadline: new Date(eventDate.getTime() - 7 * DAY),
      coverImage: "https://example.com/cover.jpg",
      updatedAt: new Date()
    },
    rsvps: [{
      guestName: "Shahana Parvin", contact: "+8801711000000", response: "yes", partySize: 2,
      dietaryNeeds: [], respondedAt: new Date(), updatedAt: new Date()
    }],
    ...fields
  });
}
const askWording = (body = { tone: "festive" }, ev = event, user = HOST) =>
  api("POST", `/api/events/${ev._id}/ai/invitation-wording`, body, user);

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_ai_wording_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  gemini.callGemini = realCallGemini;
  restorePlans();
  if (savedKey === undefined) delete process.env.GEMINI_API_KEY;
  else process.env.GEMINI_API_KEY = savedKey;
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Event.deleteMany({}), AiRequest.deleteMany({}), AiSuggestion.deleteMany({})]);
  prompts = [];
  process.env.GEMINI_API_KEY = "test-key";
  usePlans(() => "starter");
  geminiAnswers(FESTIVE);
  event = await newEvent();
});

describe("checking AI's text: the date, time and venue come from the event", () => {
  test("partOfDay uses Dhaka time", () => {
    assert.equal(partOfDay(new Date("2026-12-20T03:00:00Z")), "morning"); // 9 am
    assert.equal(partOfDay(new Date("2026-12-20T08:00:00Z")), "afternoon"); // 2 pm
    assert.equal(partOfDay(new Date("2026-12-20T13:00:00Z")), "evening"); // 7 pm
    assert.equal(partOfDay(new Date("2026-12-20T17:00:00Z")), "night"); // 11 pm
  });

  test("a made-up date, day, month, year or time is found, in English and in Bangla", () => {
    const invented = [
      "Join us at 7:30 for dinner",
      "Doors open at 7 pm",
      "Lunch is served at noon",
      "Save the date: 12/01",
      "Celebrating in 2027",
      "See you on the 12th",
      "Join us this Friday",
      "A December wedding",
      "Come on 5 May",
      "We can't wait to see you tomorrow",
      "A lovely morning with friends",
      "শুক্রবার আমাদের বিয়ে",
      "১৫ মে আমাদের বিয়ে",
      "রাত ৮টায় খাওয়া",
      "আজকের অনুষ্ঠানে আসুন",
      "মার্চের এক সন্ধ্যায়",
      "বৈশাখের প্রথম দিনে"
    ];
    for (const text of invented) assert.ok(inventedDateOrTime(text, "evening"), `should be refused: ${text}`);
  });

  test("ordinary words and the event's own part of the day are fine", () => {
    const fine = [
      "Our 50th anniversary at {venue} on {date}",
      "You may bring your family; we will march to the stage together",
      "A lovely evening with friends",
      "আমাদের মেয়ের বিয়েতে আপনাকে আমন্ত্রণ",
      "সন্ধ্যায় দেখা হবে",
      "আজীবন মনে রাখার মতো একটি দিন"
    ];
    for (const text of fine) assert.equal(inventedDateOrTime(text, "evening"), null, text);
  });

  test("parseWording keeps the title as the first line and checks the placeholders and length", () => {
    const { wording, problem } = parseWording(FESTIVE, { part: "evening" });
    assert.equal(problem, undefined);
    assert.equal(wording.text, `${FESTIVE.title}\n\n${FESTIVE.message}`);

    const cases = [
      [{ ...FESTIVE, message: FESTIVE.message.replace("{date}", "the big day") }, /must use \{date\}/],
      [{ ...FESTIVE, message: FESTIVE.message.replace("{venue}", "Gulshan Club") }, /must use \{venue\}/],
      [{ ...FESTIVE, message: `${FESTIVE.message} {dresscode}` }, /unknown placeholder \{dresscode\}/],
      [{ ...FESTIVE, message: FESTIVE.message.replace("this evening", "at 8 pm") }, /clock time/],
      [{ ...FESTIVE, message: FESTIVE.message.replace("this evening", "this morning") }, /the morning/],
      [{ ...FESTIVE, title: "Hi" }, /title must be 3 to 80/],
      [{ ...FESTIVE, title: "x".repeat(81) }, /title must be 3 to 80/],
      [{ ...FESTIVE, title: "Welcome {guest}" }, /title can't have placeholders/],
      [{ ...FESTIVE, message: `${FESTIVE.message}\n${"Join us! ".repeat(100)}` }, /more than 1000/],
      [{ ...FESTIVE, message: `<b>Hello</b> ${FESTIVE.message}` }, /HTML or markdown/],
      [{ title: FESTIVE.title }, /message is too short/],
      [[], /must be an object/]
    ];
    for (const [json, message] of cases) {
      const result = parseWording(json, { part: "evening" });
      assert.match(result.problem || "", message, JSON.stringify(json).slice(0, 80));
    }
  });
});

describe("POST /api/events/:id/ai/invitation-wording", () => {
  test("AI's text is reviewed, then applying replaces only the invitation message", async () => {
    const asked = await askWording({ tone: "festive" });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    const { suggestion, usage } = asked.body.data;
    assert.equal(suggestion.kind, "wording");
    assert.equal(suggestion.status, "pending");
    assert.deepEqual(suggestion.before, { message: event.invitation.message });
    assert.equal(suggestion.changes.message, `${FESTIVE.title}\n\n${FESTIVE.message}`);
    assert.equal(suggestion.output.tone, "festive");
    assert.equal(suggestion.output.language, "en");
    assert.equal(suggestion.output.title, FESTIVE.title);
    assert.match(suggestion.note, /Festive wording in English/);
    assert.equal(usage.used, 1);

    // Nothing changed yet.
    assert.equal((await Event.findById(event._id)).invitation.message, event.invitation.message);

    const applied = await api("POST", `/api/ai/suggestions/${suggestion._id}/apply`);
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    const saved = await Event.findById(event._id);
    assert.equal(saved.invitation.message, suggestion.changes.message);
    // Everything else on the invitation stays as the host set it.
    assert.equal(saved.invitation.template, "classic");
    assert.equal(saved.invitation.coverImage, "https://example.com/cover.jpg");
    assert.equal(saved.invitation.rsvpDeadline.getTime(), event.invitation.rsvpDeadline.getTime());
    assert.equal(saved.eventDate.getTime(), event.eventDate.getTime());
    assert.equal(saved.venue, event.venue);

    // Guests see the event's own date and venue in it.
    const shown = renderInvitation(saved, "Guest");
    assert.ok(shown.startsWith("Let's celebrate together!\n\nDear Guest,"), shown);
    assert.ok(shown.includes("Gulshan Club, Dhaka"));
    const when = event.eventDate.toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "full", timeStyle: "short" });
    assert.ok(shown.includes(when), shown);
  });

  test("Bangla wording: the prompt asks for Bangla in the tone chosen", async () => {
    geminiAnswers(BANGLA);
    const asked = await askWording({ tone: "formal", language: "bn" });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    assert.equal(asked.body.data.suggestion.output.language, "bn");
    assert.match(asked.body.data.suggestion.note, /Formal wording in Bangla/);
    assert.match(prompts[0], /Write in Bangla, in a formal tone/);
  });

  test("Gemini is told the kind of event and the host's text, never the title, venue, date or guests", async () => {
    await askWording({ tone: "friendly" });
    const prompt = prompts[0];
    assert.match(prompt, /"eventType":"wedding"/);
    assert.match(prompt, /"partOfDay":"evening"/);
    assert.match(prompt, /please come to \{title\}/);
    for (const secret of ["Rafi & Nabila", "Gulshan Club", "Shahana", "+8801711000000", "Rafi Ahmed", String(event.eventDate.getUTCFullYear())]) {
      assert.ok(!prompt.includes(secret), `the prompt shouldn't include ${secret}`);
    }
  });

  test("an answer with a made-up time is refused, stores nothing and isn't counted", async () => {
    geminiAnswers({ ...FESTIVE, message: FESTIVE.message.replace("this evening", "at 8:00 pm") });
    const asked = await askWording();
    assert.equal(asked.status, 502);
    assert.equal(code(asked), "AI_BAD_ANSWER");
    assert.equal(await AiSuggestion.countDocuments(), 0);
    assert.equal((await api("GET", "/api/ai/usage")).body.data.used, 0);
  });

  test("the tone and language are checked before AI is asked", async () => {
    for (const body of [{}, { tone: "sarcastic" }, { tone: "formal", language: "fr" }, { tone: "formal", extra: 1 }]) {
      const asked = await askWording(body);
      assert.equal(asked.status, 400, JSON.stringify(body));
    }
    assert.equal(prompts.length, 0);
    assert.equal(await AiRequest.countDocuments(), 0);
  });

  test("without a saved invitation AI isn't asked", async () => {
    const bare = await newEvent(HOST, { invitation: null });
    const asked = await askWording({ tone: "formal" }, bare);
    assert.equal(asked.status, 409);
    assert.equal(code(asked), "INVITATION_NOT_SET_UP");
    assert.equal(prompts.length, 0);
  });

  test("a passed RSVP deadline is refused before AI is asked", async () => {
    await Event.updateOne({ _id: event._id }, { $set: { "invitation.rsvpDeadline": new Date(Date.now() - DAY) } });
    const asked = await askWording({ tone: "formal" });
    assert.equal(asked.status, 409);
    assert.equal(code(asked), "RSVP_DEADLINE_PASSED");
    assert.match(asked.body.error.message, /RSVP deadline has passed/);
    assert.equal(prompts.length, 0);
    assert.equal(await AiRequest.countDocuments(), 0);
  });

  test("a locked event isn't sent to AI; someone else's event answers 404", async () => {
    await Event.updateOne({ _id: event._id }, { $set: { status: "cancelled" } });
    assert.equal(code(await askWording()), "EVENT_LOCKED");
    const other = await newEvent(OTHER_HOST);
    assert.equal((await askWording({ tone: "formal" }, other)).status, 404);
    assert.equal(prompts.length, 0);
  });

  test("the invitation edited since: applying is refused as outdated", async () => {
    const asked = await askWording();
    const { suggestion } = asked.body.data;
    const edited = await api("PUT", `/api/events/${event._id}/invitation`, {
      template: "modern",
      message: "Please join us at {venue} on {date}.",
      rsvpDeadline: event.invitation.rsvpDeadline.toISOString()
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    const applied = await api("POST", `/api/ai/suggestions/${suggestion._id}/apply`);
    assert.equal(applied.status, 409);
    assert.equal(code(applied), "SUGGESTION_OUTDATED");
    assert.equal((await Event.findById(event._id)).invitation.message, "Please join us at {venue} on {date}.");
  });
});
