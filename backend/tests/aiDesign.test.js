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
const events = require("../controllers/eventController");
const { asyncHandler } = require("../utils/apiResponse");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const gemini = require("../utils/gemini");
const { PALETTES, PALETTE_IDS, FONT_IDS, MIN_CONTRAST, contrastRatio } = require("../utils/invitationDesign");
const { parseDesign } = require("../utils/aiDesign");
const { usePlans, restorePlans } = require("./helpers/plans");

// #74: AI suggests an invitation design: a template, colour palette and font, only from the app's
// own lists. Gemini is never called: gemini.callGemini is replaced in every test.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.get("/api/invitations/:token", asyncHandler(events.getPublicInvitation));
  app.use("/api/events", eventRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f800000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f800000000000000000002", name: "Other Host", role: "host", status: "active" };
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

const WEDDING_LOOK = { template: "floral", palette: "rose", font: "elegant", reason: "Soft rose and a graceful font suit an evening wedding." };

let event;
async function newEvent(owner = HOST, fields = {}) {
  const eventDate = new Date(Date.now() + 30 * DAY);
  eventDate.setUTCHours(13, 0, 0, 0); // 7 pm in Dhaka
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
    inviteToken: `token-${new mongoose.Types.ObjectId()}`,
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
const askDesign = (ev = event, user = HOST, body = {}) => api("POST", `/api/events/${ev._id}/ai/invitation-design`, body, user);
const saveInvitation = (fields) => api("PUT", `/api/events/${event._id}/invitation`, {
  template: "classic",
  message: event.invitation.message,
  rsvpDeadline: event.invitation.rsvpDeadline.toISOString(),
  ...fields
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_ai_design_test" });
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
  geminiAnswers(WEDDING_LOOK);
  event = await newEvent();
});

describe("the app's design lists", () => {
  test("every palette keeps its heading, message and date/venue text readable (contrast at least 4.5:1)", () => {
    assert.equal(contrastRatio("#000000", "#FFFFFF").toFixed(1), "21.0");
    for (const [id, p] of Object.entries(PALETTES)) {
      for (const part of ["heading", "text", "accent"]) {
        const ratio = contrastRatio(p.background, p[part]);
        assert.ok(ratio >= MIN_CONTRAST, `${id}: ${part} ${p[part]} on ${p.background} is only ${ratio.toFixed(2)}:1`);
      }
      for (const colour of [p.background, p.heading, p.text, p.accent]) assert.match(colour, /^#[0-9A-F]{6}$/);
    }
  });

  test("the invitation editor saves a palette and font, refuses others, and guests get them", async () => {
    const saved = await saveInvitation({ palette: "midnight", font: "serif" });
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.data.invitation.palette, "midnight");
    assert.equal(saved.body.data.invitation.font, "serif");

    const shared = await api("GET", `/api/invitations/${event.inviteToken}`, undefined, null);
    assert.equal(shared.status, 200, JSON.stringify(shared.body));
    assert.equal(shared.body.data.palette, "midnight");
    assert.equal(shared.body.data.font, "serif");

    for (const bad of [{ palette: "#ff0000" }, { font: "Comic Sans" }, { palette: "neon" }, { style: "color:red" }]) {
      const refused = await saveInvitation(bad);
      assert.equal(refused.status, 400, JSON.stringify(bad));
    }

    // Leaving them out goes back to the template's own colours and font.
    const plain = await saveInvitation({});
    assert.equal(plain.status, 200);
    assert.equal(plain.body.data.invitation.palette, null);
    assert.equal(plain.body.data.invitation.font, null);
    const history = (await Event.findById(event._id)).history.filter((h) => h.type === "invitation_updated");
    assert.deepEqual(history.at(-1).changes.map((c) => c.field), ["template", "palette", "font", "rsvpDeadline"]);
  });

  test("parseDesign keeps only ids from the lists and a plain reason", () => {
    const { design, problem } = parseDesign({ ...WEDDING_LOOK, css: "body{display:none}", html: "<script>" });
    assert.equal(problem, undefined);
    assert.deepEqual(design, WEDDING_LOOK);

    const cases = [
      [{ ...WEDDING_LOOK, template: "gothic" }, /template "gothic"/],
      [{ ...WEDDING_LOOK, palette: "#FF0000" }, /palette "#FF0000"/],
      [{ ...WEDDING_LOOK, palette: undefined }, /palette "undefined"/],
      [{ ...WEDDING_LOOK, font: "Papyrus" }, /font "Papyrus"/],
      [{ ...WEDDING_LOOK, reason: "" }, /reason is missing/],
      [{ ...WEDDING_LOOK, reason: "Use <b>rose</b>" }, /HTML, CSS or colour codes/],
      [{ ...WEDDING_LOOK, reason: "Use #ff00aa for the heading" }, /HTML, CSS or colour codes/],
      [[], /must be an object/]
    ];
    for (const [json, message] of cases) assert.match(parseDesign(json).problem || "", message, JSON.stringify(json));
    assert.ok(PALETTE_IDS.length >= 5 && FONT_IDS.length >= 3);
  });
});

describe("POST /api/events/:id/ai/invitation-design", () => {
  test("AI's design is reviewed, then applying changes only the template, colours and font", async () => {
    const asked = await askDesign();
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    const { suggestion, usage } = asked.body.data;
    assert.equal(suggestion.kind, "template");
    assert.deepEqual(suggestion.changes, { template: "floral", palette: "rose", font: "elegant" });
    assert.deepEqual(suggestion.before, { template: "classic", palette: null, font: null });
    assert.equal(suggestion.note, WEDDING_LOOK.reason);
    assert.equal(usage.used, 1);
    assert.equal((await Event.findById(event._id)).invitation.template, "classic");

    const applied = await api("POST", `/api/ai/suggestions/${suggestion._id}/apply`);
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    const saved = (await Event.findById(event._id)).invitation;
    assert.equal(saved.template, "floral");
    assert.equal(saved.palette, "rose");
    assert.equal(saved.font, "elegant");
    assert.equal(saved.message, event.invitation.message);
    assert.equal(saved.coverImage, "https://example.com/cover.jpg");
    assert.equal(saved.rsvpDeadline.getTime(), event.invitation.rsvpDeadline.getTime());
  });

  test("applying AI wording later keeps the chosen colours and font", async () => {
    await saveInvitation({ palette: "gold", font: "serif" });
    event = await Event.findById(event._id);
    geminiAnswers({ title: "Join us!", message: "Dear {guest}, come to {title} on {date} at {venue} this evening." });
    const asked = await api("POST", `/api/events/${event._id}/ai/invitation-wording`, { tone: "friendly" });
    assert.equal(asked.status, 201, JSON.stringify(asked.body));
    const applied = await api("POST", `/api/ai/suggestions/${asked.body.data.suggestion._id}/apply`);
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    const saved = (await Event.findById(event._id)).invitation;
    assert.equal(saved.palette, "gold");
    assert.equal(saved.font, "serif");
  });

  test("Gemini is told the kind of event, the current design and the allowed lists, never the title, venue or guests", async () => {
    await askDesign();
    const prompt = prompts[0];
    assert.match(prompt, /"eventType":"wedding"/);
    assert.match(prompt, /"partOfDay":"evening"/);
    assert.match(prompt, /"current":\{"template":"classic","palette":null,"font":null\}/);
    for (const id of [...PALETTE_IDS, ...FONT_IDS]) assert.ok(prompt.includes(`"id":"${id}"`), id);
    for (const secret of ["Rafi & Nabila", "Gulshan Club", "Shahana", "+8801711000000", "please come to"]) {
      assert.ok(!prompt.includes(secret), `the prompt shouldn't include ${secret}`);
    }
  });

  test("a colour or font that isn't on the lists is refused, stores nothing and isn't counted", async () => {
    geminiAnswers({ ...WEDDING_LOOK, palette: "#FF69B4" });
    const asked = await askDesign();
    assert.equal(asked.status, 502);
    assert.equal(code(asked), "AI_BAD_ANSWER");
    assert.equal(await AiSuggestion.countDocuments(), 0);
    assert.equal((await api("GET", "/api/ai/usage")).body.data.used, 0);
  });

  test("checked before AI is asked: a saved invitation, an editable event of the host's, no body fields", async () => {
    const bare = await newEvent(HOST, { invitation: null, inviteToken: undefined });
    assert.equal(code(await askDesign(bare)), "INVITATION_NOT_SET_UP");
    assert.equal((await askDesign(event, HOST, { palette: "rose" })).status, 400);
    assert.equal((await askDesign(await newEvent(OTHER_HOST))).status, 404);
    await Event.updateOne({ _id: event._id }, { $set: { status: "completed" } });
    assert.equal(code(await askDesign()), "EVENT_LOCKED");
    assert.equal(prompts.length, 0);
    assert.equal(await AiRequest.countDocuments(), 0);
  });

  test("a passed RSVP deadline is refused before AI is asked", async () => {
    await Event.updateOne({ _id: event._id }, { $set: { "invitation.rsvpDeadline": new Date(Date.now() - DAY) } });
    const asked = await askDesign();
    assert.equal(asked.status, 409);
    assert.equal(code(asked), "RSVP_DEADLINE_PASSED");
    assert.match(asked.body.error.message, /RSVP deadline has passed/);
    assert.equal(prompts.length, 0);
    assert.equal(await AiRequest.countDocuments(), 0);
  });
});
