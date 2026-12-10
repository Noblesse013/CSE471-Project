// AI budget options (#71): the facts sent to Gemini, the prompt, and the check of its answer.
// The route is POST /api/events/:id/ai/budget-options (controllers/aiHelpController.js).
//
// Every option has a total and per-category amounts in BDT. The categories are the expense
// categories (models/Expense.js), so an option can be compared with what is really spent.
const Expense = require("../models/Expense");
const { buildFoodPlan } = require("../controllers/eventController");
const { checkChanges } = require("./aiSuggestions");
const { toCents, fromCents } = require("./eventHelpers");

const { EXPENSE_CATEGORIES } = Expense;
// Every option must say what it plans for these. Transport and entertainment are optional.
const REQUIRED_CATEGORIES = Object.freeze(["food", "venue", "decoration", "other"]);
const MAX_AMOUNT = 1e9;
const MAX_REASON = 300;

const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const hasPaisaOnly = (n) => Math.abs(n * 100 - Math.round(n * 100)) <= 1e-6;
const isAmount = (n) => typeof n === "number" && Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT && hasPaisaOnly(n);

// What Gemini is told about the event. Never the title, guest names or contacts: only numbers,
// the kind of event, the region, the menu and what has been spent so far.
async function budgetFacts(event) {
  const plan = buildFoodPlan(event);
  const spent = await Expense.aggregate([
    { $match: { event: event._id } },
    { $group: { _id: "$category", total: { $sum: "$amount" } } }
  ]);
  const spentByCategory = Object.fromEntries(spent.map((row) => [row._id, fromCents(toCents(row.total))]));
  return {
    currency: "BDT",
    eventType: event.eventType,
    division: event.division,
    guestCount: event.guestCount,
    expectedHeadcount: plan.headcount,
    currentBudget: event.budget,
    dietaryTags: event.dietaryTags || [],
    menu: event.menu.map((item) => ({
      dish: item.name,
      category: item.category,
      portionPerGuest: item.portionPerGuest,
      unit: item.unit,
      unitPriceBdt: item.unitPrice || 0
    })),
    estimatedFoodCost: plan.totalEstimatedCost,
    spentSoFar: { total: fromCents(spent.reduce((sum, row) => sum + toCents(row.total), 0)), byCategory: spentByCategory }
  };
}

function budgetPrompt(facts, count) {
  const shape = {
    options: [{
      label: "Standard",
      total: 250000,
      categories: { food: 150000, venue: 50000, decoration: 20000, transport: 10000, entertainment: 10000, other: 10000 },
      reason: "Comfortable for 150 guests with a mid-range hall."
    }]
  };
  return [
    "You help a host in Bangladesh plan the budget for an event. All amounts are in Bangladeshi taka (BDT).",
    `Event facts (JSON): ${JSON.stringify(facts)}`,
    count === 1
      ? "Suggest exactly 1 realistic budget for this event."
      : `Suggest exactly ${count} different budget options, from the most economical to the most generous, each with a short distinct label (for example "Simple", "Standard", "Premium").`,
    `Answer with JSON only, in this shape: ${JSON.stringify(shape)}`,
    "Rules:",
    `- categories must include ${REQUIRED_CATEGORIES.join(", ")}. transport and entertainment are optional. Use no other categories.`,
    "- Every amount is a positive number in BDT with at most 2 decimal places, and the categories add up exactly to total.",
    "- food should cover the menu for the expected headcount; estimatedFoodCost is today's food cost at the menu's prices.",
    "- spentSoFar is money already spent; an option should normally not be below it.",
    `- reason is one short sentence (under 200 characters) saying what the option assumes.`
  ].join("\n");
}

// Checks Gemini's answer. Returns { options } (the first `count`, cleaned up) or { problem }.
function parseBudgetOptions(json, count) {
  if (!isPlainObject(json) || !Array.isArray(json.options)) return { problem: "options must be a list" };
  if (json.options.length < count) return { problem: `expected ${count} options, got ${json.options.length}` };
  const options = [];
  for (const [i, raw] of json.options.slice(0, count).entries()) {
    const where = `option ${i + 1}`;
    if (!isPlainObject(raw)) return { problem: `${where} must be an object` };
    const label = typeof raw.label === "string" ? raw.label.trim() : "";
    if (label.length < 2 || label.length > 40) return { problem: `${where}: label must be 2 to 40 characters` };
    const reason = typeof raw.reason === "string" ? raw.reason.trim() : "";
    if (!reason) return { problem: `${where}: reason is missing` };
    if (!isPlainObject(raw.categories)) return { problem: `${where}: categories must be an object` };
    const unknown = Object.keys(raw.categories).find((key) => !EXPENSE_CATEGORIES.includes(key));
    if (unknown) return { problem: `${where}: unknown category "${unknown}"` };
    const missing = REQUIRED_CATEGORIES.find((key) => raw.categories[key] === undefined);
    if (missing) return { problem: `${where}: the ${missing} amount is missing` };
    const bad = Object.entries(raw.categories).find(([, amount]) => !isAmount(amount));
    if (bad) return { problem: `${where}: ${bad[0]} must be a positive amount in BDT` };
    if (!isAmount(raw.total)) return { problem: `${where}: total must be a positive amount in BDT` };
    const sum = Object.values(raw.categories).reduce((total, amount) => total + toCents(amount), 0);
    if (sum !== toCents(raw.total)) {
      return { problem: `${where}: the categories add up to BDT ${fromCents(sum)}, not the total BDT ${raw.total}` };
    }
    const problem = checkChanges("budget", { budget: raw.total });
    if (problem) return { problem: `${where}: ${problem}` };
    // In the app's category order, so every option lists them the same way.
    const categories = Object.fromEntries(EXPENSE_CATEGORIES.filter((key) => raw.categories[key] !== undefined).map((key) => [key, raw.categories[key]]));
    options.push({ label, total: raw.total, categories, reason: reason.slice(0, MAX_REASON) });
  }
  if (new Set(options.map((o) => o.label.toLowerCase())).size !== options.length) return { problem: "two options have the same label" };
  return { options };
}

module.exports = { REQUIRED_CATEGORIES, budgetFacts, budgetPrompt, parseBudgetOptions };
