// Preference matching for provider search (#98).
// Order of priority per preference:
// 1) Structured provider field exists -> match field only (no text search).
// 2) No structured field -> whole-word/phrase regex over existing vendor text as a WEAK POSITIVE signal only.
// Text matching rules: precompiled regexes, no bare "veg"/"ac" substring traps, ignore negated matches
// ("no/not/without ..."), and a missing word never counts as a match for wanted=false.

const SUPPORTED_PREFERENCE_KEYS = Object.freeze([
  "outsideCatering",
  "halal",
  "vegetarian",
  "vegan",
  "outdoor",
  "parking",
  "ac",
  "airConditioning",
  "wifi"
]);

// Canonical internal keys (ac/airConditioning merged so they score once).
const CANONICAL_KEYS = Object.freeze(["outsideCatering", "halal", "vegetarian", "vegan", "outdoor", "parking", "ac", "wifi"]);

const ALIASES = Object.freeze({ airConditioning: "ac" });

function canonicalPreferenceKey(key) {
  return ALIASES[key] || key;
}

function normalizePreferences(input) {
  if (input === undefined || input === null) return {};
  const source = { ...input };
  // Accept both names for backward compat; merge into canonical "ac" (same value must not conflict).
  if (source.ac !== undefined && source.airConditioning !== undefined && source.ac !== source.airConditioning) {
    const err = new Error("preferences.ac and preferences.airConditioning conflict.");
    err.status = 400;
    throw err;
  }
  if (source.airConditioning !== undefined && source.ac === undefined) source.ac = source.airConditioning;
  delete source.airConditioning;

  const out = {};
  for (const key of CANONICAL_KEYS) {
    if (source[key] === undefined) continue;
    out[key] = source[key];
  }
  return out;
}

const boundary = (pattern) => new RegExp(`(^|[^a-z0-9])(${pattern})(?=$|[^a-z0-9])`, "i");

const TEXT_MATCHERS = Object.freeze({
  // No structured field on Provider: text is a weak positive signal only.
  halal: [boundary("halal")],
  // "veg" is intentionally NOT used (matches "vegan"); use explicit vegetarian phrases.
  vegetarian: [boundary("vegetarian"), boundary("veg(?:gie)?\\s+friendly"), boundary("pure\\s+veg")],
  vegan: [boundary("vegan")],
  outdoor: [boundary("outdoor"), boundary("outdoors"), boundary("open\\s+air")],
  parking: [boundary("parking"), boundary("car\\s+parking"), boundary("valet\\s+parking")],
  // "ac" must not match inside "package/place/space/palace"; also accept A/C and air-conditioning phrases.
  ac: [boundary("ac"), boundary("a/c"), boundary("air\\s*conditioned"), boundary("air\\s*conditioning"), boundary("air\\s*con")],
  wifi: [boundary("wifi"), boundary("wi\\s*fi"), boundary("wireless\\s+internet")]
});

const NEGATION_BEFORE = /\b(?:no|not|without|non)\s+(?:[a-z0-9/-]+\s+){0,2}$/i;

function hasPositiveTextMatch(text, matchers) {
  const haystack = String(text || "");
  for (const re of matchers) {
    const flags = re.flags.includes("g") ? re.flags : `${re.flags}g`;
    const global = new RegExp(re.source, flags);
    let m;
    while ((m = global.exec(haystack)) !== null) {
      // m[1] is the leading boundary char/group; the actual token starts at m.index + m[1].length
      const tokenStart = m.index + (m[1] ? m[1].length : 0);
      const before = haystack.slice(Math.max(0, tokenStart - 40), tokenStart);
      if (!NEGATION_BEFORE.test(before)) return true;
      if (m.index === global.lastIndex) global.lastIndex += 1;
    }
  }
  return false;
}

function structuredMatch(provider, key, wanted) {
  // Only outsideCatering has a real structured field on Provider.
  if (key === "outsideCatering") {
    return Boolean(provider.outsideCatering && provider.outsideCatering.allowed) === wanted;
  }
  return null; // no structured field
}

function preferenceMatch(provider, key, wanted, text) {
  const structured = structuredMatch(provider, key, wanted);
  if (structured !== null) return structured;

  // No structured field: text can only give a WEAK POSITIVE signal.
  // A missing word must NOT count as a match for wanted=false.
  if (wanted === false) return false;

  const matchers = TEXT_MATCHERS[key];
  if (!matchers) return false;
  return hasPositiveTextMatch(text, matchers);
}

function textOfProvider(provider) {
  const parts = [
    provider.name,
    provider.description,
    provider.category,
    provider.location && provider.location.address,
    provider.location && provider.location.area,
    provider.location && provider.location.city
  ];
  for (const pkg of provider.packages || []) {
    parts.push(pkg.name, pkg.description, ...(pkg.inclusions || []));
  }
  return parts.filter(Boolean).join(" ").toLowerCase();
}

function scoreProvider(provider, preferences, distanceKm) {
  const text = textOfProvider(provider);
  const normalized = normalizePreferences(preferences);
  const requested = Object.entries(normalized);
  let score = 0;
  const matchedPreferences = [];

  for (const [key, wanted] of requested) {
    if (key === "outsideCatering") continue; // hard rule handled by controller, not a ranking signal
    if (preferenceMatch(provider, key, wanted, text)) {
      score += 1;
      matchedPreferences.push(key);
    }
  }

  return { score, matchedPreferences, distanceKm, text };
}

module.exports = {
  SUPPORTED_PREFERENCE_KEYS,
  CANONICAL_KEYS,
  canonicalPreferenceKey,
  normalizePreferences,
  hasPositiveTextMatch,
  preferenceMatch,
  scoreProvider,
  textOfProvider,
  TEXT_MATCHERS
};
