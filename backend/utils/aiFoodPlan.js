// AI food planning (#72): how much of each dish to make for the guests who are coming, so less food
// is wasted. The facts sent to Gemini, the prompt, and the check of its answer.
// The route is POST /api/events/:id/ai/food-plan (controllers/aiHelpController.js).
//
// AI suggests a quantity per dish for the planning headcount (the same headcount as the food plan,
// #14). The suggestion changes each dish's portion per guest, so applying it plans exactly those
// quantities through the normal menu edit. AI may add a dish only to cover a diet nobody else covers.
const Event = require("../models/Event");
const { buildFoodPlan, quantityFor } = require("../controllers/eventController");
const { checkChanges } = require("./aiSuggestions");
const { UNITS, CONTINUOUS_UNITS, toBaseUnit } = require("./units");
const { DIETARY_TAGS } = require("./dietaryTags");

const { MENU_CATEGORIES, maxPortionPerGuest } = Event;
const MAX_MENU_ITEMS = 30;
const MAX_NEW_DISHES = 5;
const MAX_REASON = 200;

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const text = (v) => (typeof v === "string" ? v.trim() : "");
const sameName = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();

// Every diet the food must cover: the host's own diets for the event, and every diet a guest who
// is coming (yes or maybe) needs, with how many people need it.
function requiredDiets(event) {
  const plan = buildFoodPlan(event);
  const guests = Object.fromEntries(plan.dietaryNeeds.map((d) => [d.need, d.guests]));
  for (const tag of event.dietaryTags || []) if (!(tag in guests)) guests[tag] = 0;
  return DIETARY_TAGS.filter((tag) => tag in guests).map((tag) => ({ diet: tag, guests: guests[tag] }));
}

// What Gemini is told: numbers, diets and the menu. Never the title, guest names or contacts.
function foodPlanFacts(event) {
  const plan = buildFoodPlan(event);
  return {
    eventType: event.eventType,
    headcount: plan.headcount,
    headcountRule: plan.headcountRule,
    attending: plan.rsvp.attending,
    maybe: plan.rsvp.maybe,
    awaitingReply: plan.rsvp.awaitingReply,
    expectedGuests: event.guestCount,
    diets: requiredDiets(event),
    menu: event.menu.map((item) => ({
      dish: item.name,
      category: item.category,
      unit: item.unit,
      portionPerGuest: item.portionPerGuest,
      plannedQuantity: item.plannedQuantity,
      unitPriceBdt: item.unitPrice || 0,
      dietaryTags: item.dietaryTags
    })),
    units: UNITS
  };
}

function foodPlanPrompt(facts) {
  const shape = {
    items: [{ dish: "Kacchi biryani", quantity: 45, unit: "kg", reason: "0.3 kg each for 150 guests" }],
    newDishes: [{
      name: "Vegetable khichuri", category: "main", quantity: 9, unit: "kg", unitPrice: 300,
      dietaryTags: ["vegan", "vegetarian"], reason: "30 vegan guests have no dish"
    }],
    summary: "120 confirmed, 30 maybe; 30 vegetarian guests."
  };
  return [
    "You help a host in Bangladesh decide how much food to prepare for an event, so enough is made and little is wasted.",
    `Event facts (JSON): ${JSON.stringify(facts)}`,
    `Plan for exactly ${facts.headcount} people (the headcount). Answer with JSON only, in this shape: ${JSON.stringify(shape)}`,
    "Rules:",
    "- items: every dish of the menu exactly once, by its exact name, with the total quantity to prepare for the headcount.",
    `- unit: one of ${UNITS.join(", ")}. Use the dish's own unit. kg, g, litre and ml take one decimal; other units are whole numbers.`,
    "- Every diet in diets must be served by at least one dish tagged with it. If no menu dish has a diet's tag,",
    `  add a dish for it in newDishes (at most ${MAX_NEW_DISHES}), with dietaryTags from: ${DIETARY_TAGS.join(", ")}. Otherwise leave newDishes empty.`,
    "- Give fewer portions of dishes that some guests can't eat, and enough of the dishes for each diet's guests.",
    "- reason: under 120 characters, with the numbers behind the quantity. summary: one sentence about the guests and diets."
  ].join("\n");
}

// The quantity in the dish's own unit, rounded up the way plans are (tenths, or whole items).
// null if the unit isn't allowed, or doesn't fit the dish (a plate can't become kg).
function toDishUnit(quantity, unit, dishUnit) {
  if (!UNITS.includes(unit)) return null;
  let amount = quantity;
  if (unit !== dishUnit) {
    const from = toBaseUnit(quantity, unit);
    const one = toBaseUnit(1, dishUnit);
    if (!from || !one || from.unit !== one.unit) return null;
    amount = from.quantity / one.quantity;
  }
  const raw = Number(amount.toFixed(6));
  return CONTINUOUS_UNITS.includes(dishUnit) ? Math.ceil(raw * 10) / 10 : Math.ceil(raw);
}

// The portion per guest that plans exactly `quantity` for `headcount` people with quantityFor().
function portionFor(quantity, headcount, unit) {
  const exact = quantity / headcount;
  for (const portion of [Math.floor(exact * 1e6) / 1e6, Number(exact.toFixed(6))]) {
    if (portion > 0 && quantityFor({ portionPerGuest: portion, unit }, headcount) === quantity) return portion;
  }
  return Number(exact.toFixed(6));
}

// Checks Gemini's answer against the event. Returns { plan } or { problem }.
// plan: { headcount, summary, items, newDishes, menu } where menu is the whole menu to save.
function parseFoodPlan(json, event, headcount) {
  if (!isPlainObject(json) || !Array.isArray(json.items)) return { problem: "items must be a list" };
  const menu = event.menu;
  const seen = new Set();
  const items = [];
  for (const [i, raw] of json.items.entries()) {
    if (!isPlainObject(raw)) return { problem: `items[${i}] must be an object` };
    const dish = menu.find((m) => sameName(m.name, text(raw.dish)));
    if (!dish) return { problem: `items[${i}]: "${text(raw.dish)}" isn't on the menu` };
    if (seen.has(dish.name)) return { problem: `"${dish.name}" is listed twice` };
    seen.add(dish.name);
    if (typeof raw.quantity !== "number" || !Number.isFinite(raw.quantity) || raw.quantity <= 0) {
      return { problem: `"${dish.name}": quantity must be a positive number` };
    }
    const quantity = toDishUnit(raw.quantity, text(raw.unit), dish.unit);
    if (quantity === null) return { problem: `"${dish.name}": unit "${text(raw.unit)}" isn't allowed for a dish measured in ${dish.unit}` };
    const portion = portionFor(quantity, headcount, dish.unit);
    if (!(portion > 0) || portion > maxPortionPerGuest(dish.unit)) {
      return { problem: `"${dish.name}": ${quantity} ${dish.unit} for ${headcount} people isn't a sensible amount` };
    }
    items.push({ dish: dish.name, unit: dish.unit, quantity, portionPerGuest: portion, nowPlanned: dish.plannedQuantity, reason: text(raw.reason).slice(0, MAX_REASON) });
  }
  const missing = menu.find((m) => !seen.has(m.name));
  if (missing) return { problem: `"${missing.name}" has no quantity` };

  const diets = requiredDiets(event);
  const coveredByMenu = new Set(menu.flatMap((m) => m.dietaryTags));
  const uncovered = diets.map((d) => d.diet).filter((diet) => !coveredByMenu.has(diet));

  const rawNew = json.newDishes === undefined || json.newDishes === null ? [] : json.newDishes;
  if (!Array.isArray(rawNew)) return { problem: "newDishes must be a list" };
  if (rawNew.length > MAX_NEW_DISHES) return { problem: `at most ${MAX_NEW_DISHES} new dishes` };
  if (menu.length + rawNew.length > MAX_MENU_ITEMS) return { problem: `a menu can have at most ${MAX_MENU_ITEMS} dishes` };
  const newDishes = [];
  for (const [i, raw] of rawNew.entries()) {
    if (!isPlainObject(raw)) return { problem: `newDishes[${i}] must be an object` };
    const name = text(raw.name);
    if (name.length < 2 || name.length > 80) return { problem: `newDishes[${i}]: name must be 2 to 80 characters` };
    if ([...menu.map((m) => m.name), ...newDishes.map((d) => d.name)].some((n) => sameName(n, name))) {
      return { problem: `newDishes[${i}]: "${name}" is already on the menu` };
    }
    const unit = text(raw.unit);
    if (!UNITS.includes(unit)) return { problem: `"${name}": unit "${unit}" isn't allowed` };
    if (typeof raw.quantity !== "number" || !Number.isFinite(raw.quantity) || raw.quantity <= 0) {
      return { problem: `"${name}": quantity must be a positive number` };
    }
    const quantity = toDishUnit(raw.quantity, unit, unit);
    const tags = Array.isArray(raw.dietaryTags) ? [...new Set(raw.dietaryTags)] : null;
    if (!tags || tags.some((t) => !DIETARY_TAGS.includes(t))) return { problem: `"${name}": dietaryTags must come from the diet list` };
    // A new dish is only for a diet that no menu dish covers.
    if (!tags.some((t) => uncovered.includes(t))) return { problem: `"${name}" doesn't cover a diet the menu is missing` };
    const category = MENU_CATEGORIES.includes(raw.category) ? raw.category : "main";
    const unitPrice = raw.unitPrice === undefined || raw.unitPrice === null ? 0 : raw.unitPrice;
    if (typeof unitPrice !== "number" || !Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1e8) {
      return { problem: `"${name}": unitPrice must be an amount in BDT` };
    }
    const portion = portionFor(quantity, headcount, unit);
    if (!(portion > 0) || portion > maxPortionPerGuest(unit)) {
      return { problem: `"${name}": ${quantity} ${unit} for ${headcount} people isn't a sensible amount` };
    }
    newDishes.push({ name, category, unit, quantity, portionPerGuest: portion, unitPrice: Math.round(unitPrice * 100) / 100, dietaryTags: tags, reason: text(raw.reason).slice(0, MAX_REASON) });
  }

  // Every diet must be served once the plan is applied.
  const coveredAfter = new Set([...coveredByMenu, ...newDishes.flatMap((d) => d.dietaryTags)]);
  const stillMissing = diets.find((d) => !coveredAfter.has(d.diet));
  if (stillMissing) return { problem: `no dish covers the ${stillMissing.diet} diet` };

  const nextMenu = [
    ...menu.map((m) => {
      const item = items.find((x) => x.dish === m.name);
      return { name: m.name, category: m.category, portionPerGuest: item.portionPerGuest, unit: m.unit, unitPrice: m.unitPrice || 0, dietaryTags: [...m.dietaryTags] };
    }),
    ...newDishes.map((d) => ({ name: d.name, category: d.category, portionPerGuest: d.portionPerGuest, unit: d.unit, unitPrice: d.unitPrice, dietaryTags: d.dietaryTags }))
  ];
  const problem = checkChanges("food_plan", { menu: nextMenu });
  if (problem) return { problem };

  const summary = text(json.summary).slice(0, MAX_REASON);
  return { plan: { headcount, summary, items, newDishes, menu: nextMenu } };
}

module.exports = { requiredDiets, foodPlanFacts, foodPlanPrompt, parseFoodPlan, toDishUnit, portionFor };
