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
const { buildFoodPlan } = require("../controllers/eventController");
const { parseFoodPlan, toDishUnit, requiredDiets } = require("../utils/aiFoodPlan");
const { usePlans, restorePlans } = require("./helpers/plans");

// #72: AI suggests how much of each dish to make for the guests who are coming, and covers every
// diet. Gemini is never called: gemini.callGemini is replaced in every test.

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

const HOST = { _id: "64f500000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f500000000000000000002", name: "Other Host", role: "host", status: "active" };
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

const reply = (guestName, contact, response, partySize, dietaryNeeds = []) =>
  ({ guestName, contact, response, partySize, dietaryNeeds, respondedAt: new Date(), updatedAt: new Date() });
// `people` guests answering `response`, as replies of up to 10 people each (the RSVP limit).
let guestNumber = 0;
function replies(people, response, dietaryNeeds = []) {
  const list = [];
  for (let left = people; left > 0; left -= 10) {
    guestNumber += 1;
    list.push(reply(`Guest ${guestNumber}`, `guest${guestNumber}@example.com`, response, Math.min(10, left), dietaryNeeds));
  }
  return list;
}
const MENU = [
  { name: "Kacchi biryani", category: "main", portionPerGuest: 0.4, unit: "kg", unitPrice: 900, dietaryTags: ["halal"], plannedQuantity: 80 },
  { name: "Vegetable pulao", category: "main", portionPerGuest: 0.3, unit: "kg", unitPrice: 300, dietaryTags: ["vegetarian", "halal"], plannedQuantity: 60 },
  { name: "Borhani", category: "drink", portionPerGuest: 1, unit: "piece", unitPrice: 40, dietaryTags: ["vegetarian"], plannedQuantity: 200 }
];
async function newEvent(fields = {}) {
  return Event.create({
    owner: HOST._id,
    title: "Rafi & Nabila Wedding",
    eventType: "wedding",
    eventDate: new Date(Date.now() + 10 * DAY),
    division: "Dhaka",
    venue: "Gulshan Club, Dhaka",
    guestCount: 200,
    budget: 300000,
    organizers: ["Rafi Ahmed"],
    status: "published",
    invitation: { template: "classic", message: "Join us for {title}!", rsvpDeadline: new Date(Date.now() - DAY), updatedAt: new Date() },
    menu: MENU,
    foodPlan: { headcount: 200, updatedAt: new Date() },
    // 150 people: 120 said yes (30 of them vegetarian), 30 maybe; the RSVP deadline has passed.
    rsvps: [
      reply("Shahana Parvin", "+8801711000000", "yes", 10),
      ...replies(80, "yes"),
      ...replies(30, "yes", ["vegetarian"]),
      ...replies(30, "maybe"),
      ...replies(50, "no")
    ],
    ...fields
  });
}
const GOOD = {
  items: [
    { dish: "Kacchi biryani", quantity: 48, unit: "kg", reason: "0.4 kg each for 120 non-vegetarian guests" },
    { dish: "Vegetable pulao", quantity: 18000, unit: "g", reason: "0.3 kg each for 30 vegetarian guests and extra" },
    { dish: "Borhani", quantity: 150, unit: "piece", reason: "One glass each" }
  ],
  newDishes: [],
  summary: "120 confirmed, 30 maybe; 30 vegetarian."
};
// The same plan for 10 people.
const GOOD_FOR_10 = {
  items: [
    { dish: "Kacchi biryani", quantity: 3, unit: "kg" },
    { dish: "Vegetable pulao", quantity: 2, unit: "kg" },
    { dish: "Borhani", quantity: 10, unit: "piece" }
  ],
  newDishes: []
};
const askFoodPlan = (ev, user = HOST) => api("POST", `/api/events/${ev._id}/ai/food-plan`, {}, user);

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_ai_food_plan_test" });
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
  geminiAnswers(GOOD);
});

describe("units and diets", () => {
  test("toDishUnit converts g/kg and ml/litre, rounds up, and refuses other units", () => {
    assert.equal(toDishUnit(18000, "g", "kg"), 18);
    assert.equal(toDishUnit(18.04, "kg", "kg"), 18.1);
    assert.equal(toDishUnit(2.5, "litre", "ml"), 2500);
    assert.equal(toDishUnit(149.2, "piece", "piece"), 150);
    assert.equal(toDishUnit(3, "kg", "plate"), null, "a plate can't become kg");
    assert.equal(toDishUnit(3, "bucket", "kg"), null, "not on utils/units.js");
    assert.equal(toDishUnit(3, "KG", "kg"), null);
  });

  test("requiredDiets: guests who are coming (yes or maybe) and the host's own diets", async () => {
    const event = await newEvent({ dietaryTags: ["halal"] });
    assert.deepEqual(requiredDiets(event), [{ diet: "vegetarian", guests: 30 }, { diet: "halal", guests: 0 }]);
  });
});

describe("parseFoodPlan: AI's quantities are checked against the menu", () => {
  test("turns quantities into portions that plan exactly those quantities", async () => {
    const event = await newEvent();
    const { plan, problem } = parseFoodPlan(GOOD, event, 150);
    assert.equal(problem, undefined);
    assert.deepEqual(plan.items.map((i) => [i.dish, i.quantity, i.unit, i.nowPlanned]), [
      ["Kacchi biryani", 48, "kg", 80], ["Vegetable pulao", 18, "kg", 60], ["Borhani", 150, "piece", 200]
    ]);
    assert.deepEqual(plan.menu.map((m) => m.portionPerGuest), [0.32, 0.12, 1]);
    assert.deepEqual(plan.menu.map((m) => m.unitPrice), [900, 300, 40], "prices stay per the dish's unit");
  });

  test("refuses unknown dishes, missing dishes, bad units and silly amounts", async () => {
    const event = await newEvent();
    const items = (change) => ({ ...GOOD, items: GOOD.items.map((item, i) => (i === 0 ? { ...item, ...change } : item)) });
    const cases = [
      [items({ dish: "Pizza" }), /"Pizza" isn't on the menu/],
      [{ ...GOOD, items: GOOD.items.slice(1) }, /"Kacchi biryani" has no quantity/],
      [{ ...GOOD, items: [...GOOD.items, GOOD.items[0]] }, /listed twice/],
      [items({ unit: "bucket" }), /unit "bucket" isn't allowed/],
      [items({ unit: "plate" }), /unit "plate" isn't allowed for a dish measured in kg/],
      [items({ quantity: -4 }), /quantity must be a positive number/],
      [items({ quantity: "48" }), /quantity must be a positive number/],
      [items({ quantity: 50000 }), /isn't a sensible amount/],
      [{ items: "lots" }, /items must be a list/]
    ];
    for (const [json, message] of cases) assert.match(parseFoodPlan(json, event, 150).problem, message, JSON.stringify(json));
  });

  test("every diet must be covered: AI may add a dish only for a diet nobody covers", async () => {
    const event = await newEvent({ rsvps: [reply("Jamal Hossain", "jamal@example.com", "yes", 10, ["vegan"])] });
    assert.match(parseFoodPlan(GOOD_FOR_10, event, 10).problem, /no dish covers the vegan diet/);

    const khichuri = { name: "Vegetable khichuri", category: "main", quantity: 3, unit: "kg", unitPrice: 300, dietaryTags: ["vegan", "vegetarian"], reason: "10 vegan guests" };
    const { plan } = parseFoodPlan({ ...GOOD_FOR_10, newDishes: [khichuri] }, event, 10);
    assert.deepEqual(plan.newDishes.map((d) => [d.name, d.quantity, d.dietaryTags]), [["Vegetable khichuri", 3, ["vegan", "vegetarian"]]]);
    assert.equal(plan.menu.length, 4);

    assert.match(parseFoodPlan({ ...GOOD_FOR_10, newDishes: [{ ...khichuri, dietaryTags: ["vegetarian"] }] }, event, 10).problem, /doesn't cover a diet the menu is missing/);
    assert.match(parseFoodPlan({ ...GOOD_FOR_10, newDishes: [{ ...khichuri, dietaryTags: ["paleo"] }] }, event, 10).problem, /diet list/);
    assert.match(parseFoodPlan({ ...GOOD_FOR_10, newDishes: [{ ...khichuri, name: "Borhani" }] }, event, 10).problem, /already on the menu/);
    assert.match(parseFoodPlan({ ...GOOD_FOR_10, newDishes: [{ ...khichuri, unit: "cup" }] }, event, 10).problem, /unit "cup" isn't allowed/);
  });
});

describe("POST /api/events/:id/ai/food-plan", () => {
  test("plans for the headcount, and applying it updates the menu quantities once", async () => {
    const event = await newEvent();
    assert.equal(buildFoodPlan(event).headcount, 150, "120 yes + 30 maybe after the deadline");
    const res = await askFoodPlan(event);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const suggestion = res.body.data.suggestion;
    assert.equal(suggestion.kind, "food_plan");
    assert.equal(suggestion.output.headcount, 150);
    assert.match(suggestion.note, /120 confirmed, 30 maybe; 30 vegetarian/);
    assert.equal(res.body.data.usage.used, 1);
    assert.match(prompts[0], /Plan for exactly 150 people/);
    assert.match(prompts[0], /"diets":\[\{"diet":"vegetarian","guests":30\}\]/);
    for (const secret of ["Rafi", "Nabila", "Shahana", "+8801711000000", "guest1@example.com"]) assert.ok(!prompts[0].includes(secret), secret);

    assert.deepEqual((await Event.findById(event._id)).menu.map((m) => m.plannedQuantity), [80, 60, 200], "nothing changes until Apply");
    const applied = await api("POST", `/api/ai/suggestions/${suggestion._id}/apply`);
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    const saved = await Event.findById(event._id);
    assert.deepEqual(saved.menu.map((m) => [m.name, m.plannedQuantity, m.unit]), [["Kacchi biryani", 48, "kg"], ["Vegetable pulao", 18, "kg"], ["Borhani", 150, "piece"]]);
    assert.equal(saved.foodPlan.headcount, 150, "the plan is now for the headcount AI planned for");
    assert.equal(buildFoodPlan(saved).needsUpdate, false);
    assert.equal(saved.history.at(-1).note, "Applied an AI suggestion.");
  });

  test("same dishes and portions for a new headcount still update the plan", async () => {
    const event = await newEvent();
    geminiAnswers({
      items: [
        { dish: "Kacchi biryani", quantity: 60, unit: "kg" },
        { dish: "Vegetable pulao", quantity: 45, unit: "kg" },
        { dish: "Borhani", quantity: 150, unit: "piece" }
      ],
      newDishes: []
    });
    const res = await askFoodPlan(event);
    assert.equal(res.status, 201, JSON.stringify(res.body));
    const suggestion = res.body.data.suggestion;
    assert.equal(suggestion.output.headcount, 150);
    // No portion changed: only the headcount (200 -> 150) and so the planned amounts are new.
    assert.deepEqual(suggestion.changes.menu.map((m) => m.portionPerGuest), [0.4, 0.3, 1]);

    const applied = await api("POST", `/api/ai/suggestions/${suggestion._id}/apply`);
    assert.equal(applied.status, 200, JSON.stringify(applied.body));
    assert.equal(applied.body.data.changed, true);
    const saved = await Event.findById(event._id);
    assert.equal(saved.foodPlan.headcount, 150, "the headcount moved to the one AI planned for");
    assert.deepEqual(saved.menu.map((m) => m.plannedQuantity), [60, 45, 150]);
    assert.equal(buildFoodPlan(saved).needsUpdate, false);
  });

  test("an answer that leaves a diet uncovered is refused and not counted", async () => {
    const event = await newEvent({ rsvps: [reply("Jamal Hossain", "jamal@example.com", "yes", 10, ["vegan"])] });
    geminiAnswers(GOOD_FOR_10);
    const res = await askFoodPlan(event);
    assert.equal(code(res), "AI_BAD_ANSWER");
    assert.equal(await AiSuggestion.countDocuments(), 0);
    assert.equal((await api("GET", "/api/ai/usage")).body.data.used, 0);
  });

  test("an empty menu or nobody to plan for is refused before AI is asked", async () => {
    assert.equal(code(await askFoodPlan(await newEvent({ menu: [] }))), "MENU_EMPTY");
    const nobody = await newEvent({ rsvps: replies(200, "no") });
    assert.equal(code(await askFoodPlan(nobody)), "NO_GUESTS_TO_PLAN");
    assert.equal(prompts.length, 0);
  });

  test("locked events, other hosts' events and other roles are refused", async () => {
    const event = await newEvent();
    assert.equal(code(await askFoodPlan(event, OTHER_HOST)), "EVENT_NOT_FOUND");
    assert.equal((await askFoodPlan(event, { ...HOST, role: "donor" })).status, 403);
    await Event.updateOne({ _id: event._id }, { $set: { status: "cancelled" } });
    assert.equal(code(await askFoodPlan(event)), "EVENT_LOCKED");
    assert.equal(prompts.length, 0);
  });
});
