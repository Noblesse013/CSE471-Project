// The ONE list of food types (diets) for the whole app: event menus and RSVPs (#11, #13),
// and surplus food posts, requests and matching (#24, #26, #27). Import it, never copy it.
//
//   const { DIETARY_TAGS, DIETARY_LABELS, normalizeDietaryTags } = require("../utils/dietaryTags");
//
// Rules:
// - The database stores the KEYS ("gluten_free"); pages show the LABELS ("Gluten-free").
// - Only ADD new tags at the end. Never rename or remove one: saved events and food posts use them.
//   tests/dietaryTags.test.js fails if an existing tag changes. Tell the team when you add one.
// - Free-text needs like "no shellfish" are custom tags. Keep them in a separate field,
//   because matching (#27) only understands this list.

const DIETARY_TAGS = Object.freeze([
  "vegetarian",
  "vegan",
  "halal",
  "gluten_free",
  "nut_free",
  "dairy_free",
  "diabetic"
]);

const DIETARY_LABELS = Object.freeze({
  vegetarian: "Vegetarian",
  vegan: "Vegan",
  halal: "Halal",
  gluten_free: "Gluten-free",
  nut_free: "Nut-free",
  dairy_free: "Dairy-free",
  diabetic: "Diabetic"
});

// Tags that protect people from an allergic reaction. Pages should show these more clearly,
// because a wrong tag can make someone ill.
const ALLERGY_TAGS = Object.freeze(["gluten_free", "nut_free", "dairy_free"]);

// "Halal", " halal ", "HALAL", "Gluten-free" and "gluten free" all become their key.
// Returns null for anything that isn't on the list.
function normalizeDietaryTag(value) {
  if (typeof value !== "string") return null;
  const key = value.trim().toLowerCase().replace(/[\s-]+/g, "_");
  return DIETARY_TAGS.includes(key) ? key : null;
}

// Cleans a list from a request: { tags: the keys, without repeats, in list order; unknown: what didn't match }.
// The caller decides what to do with unknown values (usually a 400 that names them).
function normalizeDietaryTags(values) {
  const found = new Set();
  const unknown = [];
  for (const value of Array.isArray(values) ? values : []) {
    const key = normalizeDietaryTag(value);
    if (key) found.add(key);
    else unknown.push(value);
  }
  return { tags: DIETARY_TAGS.filter((tag) => found.has(tag)), unknown };
}

module.exports = { DIETARY_TAGS, DIETARY_LABELS, ALLERGY_TAGS, normalizeDietaryTag, normalizeDietaryTags };
