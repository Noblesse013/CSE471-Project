const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const Expense = require("../models/Expense");
const AiRequest = require("../models/AiRequest");
const AiSuggestion = require("../models/AiSuggestion");
const eventRoutes = require("../routes/api/eventRoutes");
const aiRoutes = require("../routes/api/aiRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const gemini = require("../utils/gemini");
const { parseBudgetOptions } = require("../utils/aiBudget");
const { usePlans, restorePlans } = require("./helpers/plans");

// #71: AI compares budget options. The number of options follows the plan (Starter 1, Plus 2,
// Pro 5, Enterprise 10). Gemini is never called: gemini.callGemini is replaced in every test.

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

const HOST = { _id: "64f400000000000000000001", name: "Demo Host", role: "host", status: "active" };
const PLUS_HOST = { _id: "64f400000000000000000002", name: "Plus Host", role: "host", status: "active" };
const DONOR = { _id: "64f400000000000000000003", name: "Donor", role: "donor", status: "active" };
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

const option = (label, food, venue, decoration, other, extra = {}) => ({
  label,
  total: food + venue + decoration + other + Object.values(extra).reduce((a, b) => a + b, 0),
  categories: { food, venue, decoration, other, ...extra },
  reason: `${label} plan for the guests.`
});
const SIMPLE = option("Simple", 60000, 15000, 5000, 5000);
const STANDARD = option("Standard", 80000, 25000, 10000, 5000, { transport: 5000 });
const PREMIUM = option("Premium", 120000, 50000, 25000, 10000, { entertainment: 15000 });

let event;
async function newEvent(owner = HOST, fields = {}) {
  return Event.create({
    owner: owner._id,
    title: "Rafi & Nabila Wedding",
    eventType: "wedding",
    eventDate: new Date(Date.now() + 30 * DAY),
    division: "Dhaka",
    venue: "Gulshan Club, Dhaka",
    guestCount: 150,
    budget: 100000,
    organizers: ["Rafi Ahmed"],
    menu: [{ name: "Kacchi biryani", category: "main", portionPerGuest: 0.4, unit: "kg", unitPrice: 900, dietaryTags: ["halal"], plannedQuantity: 60 }],
    foodPlan: { headcount: 150, updatedAt: new Date() },
    rsvps: [{
      guestName: "Shahana Parvin", contact: "+8801711000000", response: "yes", partySize: 2,
      dietaryNeeds: [], respondedAt: new Date(), updatedAt: new Date()
    }],
    ...fields
  });
}
const askBudget = (ev = event, user = HOST) => api("POST", `/api/events/${ev._id}/ai/budget-options`, {}, user);

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_ai_budget_test" });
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
  await Promise.all([Event.deleteMany({}), Expense.deleteMany({}), AiRequest.deleteMany({}), AiSuggestion.deleteMany({})]);
  prompts = [];
  process.env.GEMINI_API_KEY = "test-key";
  usePlans((user) => (user._id === PLUS_HOST._id ? "plus" : "starter"));
  geminiAnswers({ options: [SIMPLE, STANDARD, PREMIUM] });
  event = await newEvent();
});

describe("parseBudgetOptions: AI's numbers are checked before anything is stored", () => {
  test("keeps the first N options, in the app's category order", () => {
    const { options, problem } = parseBudgetOptions({ options: [STANDARD, SIMPLE, PREMIUM] }, 2);
    assert.equal(problem, undefined);
    assert.deepEqual(options.map((o) => o.label), ["Standard", "Simple"]);
    assert.deepEqual(Object.keys(options[0].categories), ["food", "venue", "decoration", "transport", "other"]);
  });

  test("refuses amounts that don't add up, aren't positive or aren't taka", () => {
    const cases = [
      [{ options: [{ ...SIMPLE, total: SIMPLE.total + 1 }] }, /add up to BDT 85000, not the total BDT 85001/],
      [{ options: [{ ...SIMPLE, categories: { ...SIMPLE.categories, decoration: -5000 } }] }, /decoration must be a positive amount/],
      [{ options: [{ ...SIMPLE, categories: { ...SIMPLE.categories, decoration: 0 } }] }, /decoration must be a positive amount/],
      [{ options: [{ ...SIMPLE, categories: { ...SIMPLE.categories, decoration: "5000" } }] }, /decoration must be a positive amount/],
      [{ options: [{ ...SIMPLE, categories: { ...SIMPLE.categories, other: 5000.555 } }] }, /other must be a positive amount/],
      [{ options: [{ ...SIMPLE, categories: { food: 60000, venue: 15000, other: 10000 } }] }, /decoration amount is missing/],
      [{ options: [{ ...SIMPLE, categories: { ...SIMPLE.categories, catering: 1 } }] }, /unknown category "catering"/],
      [{ options: [{ ...SIMPLE, total: -85000 }] }, /total must be a positive amount/],
      [{ options: [{ ...SIMPLE, label: "" }] }, /label/],
      [{ options: [{ ...SIMPLE, reason: " " }] }, /reason is missing/],
      [{ options: [SIMPLE, { ...STANDARD, label: "simple" }] }, /same label/],
      [{ options: [SIMPLE] }, /expected 2 options, got 1/],
      [{ options: "lots" }, /options must be a list/],
      [{}, /options must be a list/]
    ];
    for (const [json, message] of cases) {
      const count = message.source.includes("expected 2") || message.source.includes("same label") ? 2 : 1;
      assert.match(parseBudgetOptions(json, count).problem, message, JSON.stringify(json));
    }
  });
});

describe("POST /api/events/:id/ai/budget-options", () => {
  test("Plus: 2 options side by side from one AI request; applying one sets the budget", async () => {
    const plusEvent = await newEvent(PLUS_HOST);
    const res = await askBudget(plusEvent, PLUS_HOST);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const [first, second] = res.body.data.suggestions;
    assert.equal(res.body.data.suggestions.length, 2);
    assert.equal(prompts.length, 1, "one request to Gemini");
    assert.match(prompts[0], /exactly 2 different budget options/);
    assert.deepEqual(res.body.data.usage, { used: 1, limit: 30, resetsOn: res.body.data.usage.resetsOn });

    assert.equal(first.kind, "budget");
    assert.equal(first.status, "pending");
    assert.deepEqual(first.changes, { budget: 85000 });
    assert.deepEqual(first.before, { budget: 100000 });
    assert.equal(first.output.label, "Simple");
    assert.deepEqual(first.output.categories, SIMPLE.categories);
    assert.match(first.note, /^Simple: /);
    assert.ok(first.batch && first.batch === second.batch, "both options belong to one comparison");

    assert.equal((await Event.findById(plusEvent._id)).budget, 100000, "nothing changes until Apply");
    const applied = await api("POST", `/api/ai/suggestions/${second._id}/apply`, undefined, PLUS_HOST);
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    assert.equal(applied.body.data.event.budget, STANDARD.total);
    assert.equal((await Event.findById(plusEvent._id)).budget, STANDARD.total);
    assert.equal((await AiSuggestion.findById(first._id)).status, "discarded", "the option not chosen is closed");
  });

  test("Starter gets 1 option", async () => {
    const res = await askBudget();
    assert.equal(res.status, 201);
    assert.equal(res.body.data.suggestions.length, 1);
    assert.match(prompts[0], /exactly 1 realistic budget/);
  });

  test("Pro gets 5 and Enterprise 10", async () => {
    const many = Array.from({ length: 10 }, (_, i) => option(`Option ${i + 1}`, 50000 + i * 1000, 20000, 5000, 5000));
    geminiAnswers({ options: many });
    usePlans(() => "pro");
    assert.equal((await askBudget()).body.data.suggestions.length, 5);
    usePlans(() => "enterprise");
    assert.equal((await askBudget()).body.data.suggestions.length, 10);
  });

  test("Gemini is told the numbers, never the title, guest names or contacts", async () => {
    await Expense.create({
      event: event._id, title: "Hall deposit", category: "venue", amount: 20000, paidBy: "Rafi Ahmed",
      splitType: "equal", shares: [{ member: "Rafi Ahmed", amount: 20000 }], incurredOn: new Date()
    });
    await askBudget();
    const prompt = prompts[0];
    for (const secret of ["Rafi", "Nabila", "Shahana", "+8801711000000", "Gulshan Club"]) {
      assert.ok(!prompt.includes(secret), `the prompt must not include ${secret}`);
    }
    assert.match(prompt, /"guestCount":150/);
    assert.match(prompt, /"currentBudget":100000/);
    assert.match(prompt, /"dish":"Kacchi biryani"/);
    assert.match(prompt, /"spentSoFar":\{"total":20000,"byCategory":\{"venue":20000\}\}/);
    assert.match(prompt, /BDT/);
  });

  test("an answer whose numbers don't add up is refused, stores nothing and isn't counted", async () => {
    geminiAnswers({ options: [{ ...SIMPLE, total: 99999 }] });
    const res = await askBudget();
    assert.equal(res.status, 502);
    assert.equal(code(res), "AI_BAD_ANSWER");
    assert.equal(await AiSuggestion.countDocuments(), 0);
    assert.equal((await api("GET", "/api/ai/usage")).body.data.used, 0);
  });

  test("a locked event isn't sent to AI", async () => {
    await Event.updateOne({ _id: event._id }, { $set: { status: "completed", eventDate: new Date(Date.now() - DAY) } });
    assert.equal(code(await askBudget()), "EVENT_LOCKED");
    assert.equal(prompts.length, 0);
    assert.equal(await AiRequest.countDocuments(), 0);
  });

  test("someone else's event answers 404; other roles 403; logged out 401", async () => {
    assert.equal(code(await askBudget(event, PLUS_HOST)), "EVENT_NOT_FOUND");
    assert.equal((await askBudget(event, DONOR)).status, 403);
    assert.equal((await askBudget(event, null)).status, 401);
    assert.equal(prompts.length, 0);
  });

  test("without a Gemini key it answers 503 and counts nothing", async () => {
    delete process.env.GEMINI_API_KEY;
    const res = await askBudget();
    assert.equal(res.status, 503);
    assert.equal(code(res), "AI_NOT_SET_UP");
    assert.equal(await AiRequest.countDocuments(), 0);
  });

  test("Plus: after 30 AI requests this month the next one is refused with an upgrade message", async () => {
    const plusEvent = await newEvent(PLUS_HOST);
    await AiRequest.insertMany(Array.from({ length: 30 }, () => ({ user: PLUS_HOST._id, kind: "budget", ok: true })));
    const res = await askBudget(plusEvent, PLUS_HOST);
    assert.equal(res.status, 403);
    assert.equal(code(res), "PLAN_LIMIT_REACHED");
    assert.match(res.body.error.message, /all 30 AI requests.*Upgrade your plan/);
    assert.equal(prompts.length, 0);
  });

  test("an unknown body field is refused before AI is asked", async () => {
    const res = await api("POST", `/api/events/${event._id}/ai/budget-options`, { options: 99 });
    assert.equal(res.status, 400);
    assert.equal(prompts.length, 0);
  });
});
