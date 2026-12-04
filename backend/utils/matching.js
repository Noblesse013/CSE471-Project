// #27 Donation matching: which food posts suit a food request, best first.
//
// Step 1, HARD FILTERS: a post that fails any of these is never suggested, not even last:
//   closed (cancelled, fully reserved, or expired: FoodListing.isExpired), a missing diet,
//   a unit that can't be compared, a pickup window that starts after the request's deadline,
//   too far away (or no coordinates), or the coordinator's own post.
// Step 2, SCORE what's left: closer, covers more of the need, and pickup ending sooner (so food
//   isn't wasted) are better. Ties go to the earlier pickup, then the older post, so the order is stable.
//
// This file is the ONE place for the matching rules. Reservations (#28) call checkMatch() again
// at reserve time, so a post can't be reserved for a request it doesn't suit.
const FoodListing = require("../models/FoodListing");
const { toBaseUnit } = require("./units");
const { DIETARY_LABELS } = require("./dietaryTags");

const DEFAULT_MAX_DISTANCE_KM = 15;
const HOUR = 60 * 60 * 1000;
// Pickup windows are at most 72 hours (#24), so that's the "least urgent" end of the scale.
const URGENCY_HORIZON_HOURS = FoodListing.MAX_PICKUP_WINDOW_HOURS;

const WEIGHTS = Object.freeze({ distance: 0.4, coverage: 0.4, urgency: 0.2 });

// Diets that a post's tag also satisfies. Vegan food has no meat or dairy, so it is also
// vegetarian and dairy-free. Nothing else is assumed: halal and allergy tags must be on the post.
const DIET_ALSO_FITS = Object.freeze({
  vegan: Object.freeze(["vegetarian", "dairy_free"])
});

// Why a post was left out, for the "no matches" explanation.
const SKIP_REASONS = Object.freeze({
  closed: "already reserved, cancelled or expired",
  diet: "doesn't fit your dietary needs",
  unit: "is measured in a different unit",
  time: "can't be picked up before your deadline",
  distance: "is too far away",
  own: "is your own post"
});

function maxDistanceKm() {
  const fromEnv = Number(process.env.MATCH_MAX_DISTANCE_KM);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : DEFAULT_MAX_DISTANCE_KM;
}

// Every diet a post fits, including the ones its tags imply.
function dietsFitted(tags) {
  const fitted = new Set(tags || []);
  for (const tag of tags || []) for (const also of DIET_ALSO_FITS[tag] || []) fitted.add(also);
  return fitted;
}

// The request's diets the post does NOT fit. Empty means the diet is fine.
function missingDiets(listing, request) {
  const fitted = dietsFitted(listing.dietaryTags);
  return (request.dietaryNeeds || []).filter((need) => !fitted.has(need));
}

// 500 g -> 0.5 kg. null when the units can't be compared (kg vs plates).
function convertQuantity(quantity, fromUnit, toUnit) {
  if (fromUnit === toUnit) return quantity;
  const from = toBaseUnit(quantity, fromUnit);
  const one = toBaseUnit(1, toUnit);
  if (!from || !one || from.unit !== one.unit) return null;
  return Math.round((from.quantity / one.quantity) * 1e6) / 1e6;
}

const hasCoordinates = (place) => Boolean(place) && Number.isFinite(place.lat) && Number.isFinite(place.lon);

// Straight-line distance in km between two { lat, lon } (the haversine formula).
function distanceKm(a, b) {
  const R = 6371;
  const rad = (deg) => (deg * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

// How much of the request is still needed, in the request's unit. #28 reservations lower it.
function stillNeeded(request) {
  return Math.max(0, Math.round((request.quantity - (request.reservedQuantity || 0)) * 1e6) / 1e6);
}

// The hard filters for one post and one request.
// Returns { ok: false, reason } (a SKIP_REASONS key) or { ok: true, distanceKm, available }
// where `available` is what's left of the post, in the request's unit.
function checkMatch(listing, request, { now = new Date(), maxKm = maxDistanceKm() } = {}) {
  if (!FoodListing.ACTIVE_STATUSES.includes(listing.status) || FoodListing.isExpired(listing, now) || !(listing.remainingQuantity > 0)) {
    return { ok: false, reason: "closed" };
  }
  if (String(listing.donor) === String(request.coordinator)) return { ok: false, reason: "own" };
  if (missingDiets(listing, request).length) return { ok: false, reason: "diet" };
  const available = convertQuantity(listing.remainingQuantity, listing.unit, request.unit);
  if (available === null) return { ok: false, reason: "unit" };
  // The pickup must still be open now and start before the food is needed.
  if (listing.pickupEnd <= now || listing.pickupStart > request.deadline) return { ok: false, reason: "time" };
  if (!hasCoordinates(listing.pickupLocation) || !hasCoordinates(request.location)) return { ok: false, reason: "distance" };
  const km = distanceKm(listing.pickupLocation, request.location);
  if (km > maxKm) return { ok: false, reason: "distance" };
  return { ok: true, distanceKm: km, available };
}

// 0..100, higher is better.
function scoreMatch({ distanceKm: km, available }, listing, request, { now, maxKm }) {
  const needed = stillNeeded(request);
  const closeness = 1 - Math.min(km, maxKm) / maxKm;
  const coverage = needed > 0 ? Math.min(available / needed, 1) : 1;
  const hoursLeft = Math.max(0, (listing.pickupEnd - now) / HOUR);
  const urgency = 1 - Math.min(hoursLeft, URGENCY_HORIZON_HOURS) / URGENCY_HORIZON_HOURS;
  const score = WEIGHTS.distance * closeness + WEIGHTS.coverage * coverage + WEIGHTS.urgency * urgency;
  return Math.round(score * 1000) / 10;
}

const dhakaTime = (date) => new Date(date).toLocaleString("en-GB", {
  timeZone: "Asia/Dhaka", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true
});

// The short "why" line for one match: "2.3 km · Halal · 20 of 30 kg · pickup until 28 Oct, 9:00 pm".
function matchReasons(check, listing, request) {
  const needed = stillNeeded(request);
  const reasons = [`${check.distanceKm < 1 ? check.distanceKm.toFixed(2) : check.distanceKm.toFixed(1)} km away`];
  const diets = (request.dietaryNeeds || []).map((tag) => DIETARY_LABELS[tag] || tag);
  if (diets.length) reasons.push(diets.join(", "));
  const amount = Math.round(Math.min(check.available, needed) * 1e6) / 1e6;
  reasons.push(`${amount} of ${needed} ${request.unit}${check.available >= needed ? " (all you need)" : ""}`);
  reasons.push(`pickup until ${dhakaTime(listing.pickupEnd)}`);
  return reasons;
}

// Ranks the posts for one request. Returns { matches, skipped } where skipped counts the
// posts left out by each hard filter (for the "no matches yet" explanation).
function rankMatches(listings, request, { now = new Date(), maxKm = maxDistanceKm(), limit = 20 } = {}) {
  const skipped = {};
  const matches = [];
  for (const listing of listings) {
    const check = checkMatch(listing, request, { now, maxKm });
    if (!check.ok) {
      skipped[check.reason] = (skipped[check.reason] || 0) + 1;
      continue;
    }
    matches.push({
      listing,
      score: scoreMatch(check, listing, request, { now, maxKm }),
      distanceKm: Math.round(check.distanceKm * 100) / 100,
      availableQuantity: check.available,
      coversNeed: check.available >= stillNeeded(request),
      reasons: matchReasons(check, listing, request)
    });
  }
  matches.sort((a, b) =>
    b.score - a.score ||
    a.listing.pickupStart - b.listing.pickupStart ||
    String(a.listing._id).localeCompare(String(b.listing._id))
  );
  return { matches: matches.slice(0, limit), skipped };
}

// The units a request's posts could be in (kg matches kg and g; plates only plates). For the database query.
function comparableUnits(unit, units) {
  return units.filter((other) => convertQuantity(1, other, unit) !== null);
}

module.exports = {
  DEFAULT_MAX_DISTANCE_KM,
  DIET_ALSO_FITS,
  SKIP_REASONS,
  WEIGHTS,
  maxDistanceKm,
  dietsFitted,
  missingDiets,
  convertQuantity,
  distanceKm,
  stillNeeded,
  checkMatch,
  scoreMatch,
  rankMatches,
  comparableUnits
};
