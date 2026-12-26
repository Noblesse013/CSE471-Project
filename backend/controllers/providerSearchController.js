const Provider = require("../models/Provider");
const { ApiError } = require("../utils/apiResponse");
const { helpers } = require("./providerController");
const { BOOKABLE_FILTER, filterBookable } = require("../middleware/providerAccess");
const { packageTotal } = require("../utils/packagePrice");
const { attachBookedSlots } = require("../utils/bookings");
const { ratingsFor } = require("../utils/bookingReviews");
const { SUPPORTED_PREFERENCE_KEYS, normalizePreferences, scoreProvider: scorePreferenceMatch } = require("../utils/providerPreferences");

const { bad, parseQueryInt, parseQueryBool, requireDate, dayAvailability, escapeRegex } = helpers;
const { CATEGORIES, HOSTING_CATEGORIES, SHIFT_NAMES } = Provider;
const MAX_PER_CATEGORY = 10;
// ?limit= asks for more per category, up to this (the /vendors page shows every vendor of a type).
const MAX_SEARCH_LIMIT = 50;

function parsePreferences(value) {
  if (value === undefined || value === null || value === "") return {};
  let raw = value;
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) return {};
    try {
      raw = JSON.parse(trimmed);
    } catch {
      throw bad("preferences must be a JSON object, e.g. {\"halal\":true}.");
    }
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw bad("preferences must be an object.");
  }
  const prefs = {};
  for (const [key, val] of Object.entries(raw)) {
    if (typeof key !== "string" || !key.trim()) throw bad("preferences keys must be non-empty strings.");
    const normalizedKey = key.trim();
    if (!SUPPORTED_PREFERENCE_KEYS.includes(normalizedKey)) {
      throw bad("preferences." + normalizedKey + " is not supported. Supported: " + SUPPORTED_PREFERENCE_KEYS.join(", ") + ".");
    }
    if (typeof val !== "boolean") throw bad("preferences." + normalizedKey + " must be true or false.");
    prefs[normalizedKey] = val;
  }
  try {
    return normalizePreferences(prefs);
  } catch (err) {
    throw bad(err.message);
  }
}

function distanceKm(a, b) {
  if (!a || !b || !Number.isFinite(a.lat) || !Number.isFinite(a.lon) || !Number.isFinite(b.lat) || !Number.isFinite(b.lon)) return null;
  const toRad = (d) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLon = toRad(b.lon - a.lon);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  return Math.round(R * 2 * Math.atan2(Math.sqrt(s), Math.sqrt(1 - s)) * 10) / 10;
}

function pickLocation(place) {
  return { lat: place.lat, lon: place.lon, displayName: place.displayName };
}

async function geocodeLocation(query) {
  const q = typeof query === "string" ? query.trim() : "";
  if (q.length < 2) throw bad("location is required (at least 2 characters).");
  if (q.length > 200) throw bad("location must be at most 200 characters.");
  const country = "bd";
  const limit = 1;
  const key = q.toLowerCase() + "|" + limit + "|" + country;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) {
    return hit.data[0] ? pickLocation(hit.data[0]) : null;
  }
  const params = new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: String(limit), countrycodes: country });
  let response;
  try {
    response = await rateLimitedFetch(NOMINATIM_URL + "?" + params, {
      headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" }
    });
  } catch {
    throw new ApiError(502, "GEOCODER_UNAVAILABLE", "The location service could not be reached. Try again later.");
  }
  if (!response.ok) {
    throw new ApiError(502, "GEOCODER_ERROR", "The location service returned an error (HTTP " + response.status + ").");
  }
  let places;
  try { places = await response.json(); } catch { throw new ApiError(502, "GEOCODER_ERROR", "The location service sent an unreadable response."); }
  if (!Array.isArray(places)) throw new ApiError(502, "GEOCODER_ERROR", "The location service sent an unexpected response.");
  const data = places.map(toLocation);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { data, expires: Date.now() + CACHE_TTL_MS });
  return data[0] ? pickLocation(data[0]) : null;
}

// ================= Location search (OpenStreetMap Nominatim) =================

const NOMINATIM_URL = "https://nominatim.openstreetmap.org/search";
// Nominatim's usage policy asks every app to identify itself.
const USER_AGENT = "UTSHOB-CSE471-Project/1.0 (student coursework)";
const TIMEOUT_MS = 5000;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 200;
const MAX_LIMIT = 10;

// Cache hits bypass the shared outbound-start queue.
const cache = new Map();
// Shared by all requests in this server process. Deploy one geocoding worker.
let startQueue = Promise.resolve();
let lastStart = -Infinity;
function rateLimitedFetch(url, options) {
  const request = startQueue.then(async () => {
    let remaining;
    while ((remaining = 1000 - (performance.now() - lastStart)) > 0) {
      await new Promise((resolve) => setTimeout(resolve, Math.ceil(remaining)));
    }
    lastStart = performance.now();
    // Start the timeout only when the outbound request actually starts.
    return { response: globalThis.fetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) }) };
  });
  startQueue = request.then(() => undefined, () => undefined);
  return request.then(({ response }) => response);
}

function clearLocationCache() {
  cache.clear();
}

function toLocation(place) {
  const a = place.address || {};
  return {
    displayName: place.display_name,
    lat: Number(place.lat),
    lon: Number(place.lon),
    type: place.type || null,
    osmType: place.osm_type || null,
    osmId: place.osm_id ?? null,
    // Same shape as a provider's location, so a result can be saved directly.
    location: {
      address: place.display_name,
      area: a.suburb || a.neighbourhood || a.quarter || a.city_district || "",
      city: a.city || a.town || a.village || a.state_district || a.state || "",
      lat: Number(place.lat),
      lon: Number(place.lon)
    }
  };
}

// GET /api/locations/search?q=Gulshan&limit=5&country=bd
async function searchLocations(req, res) {
  const q = typeof req.query.q === "string" ? req.query.q.trim() : "";
  if (q.length < 2) throw bad("q is required (at least 2 characters).");
  if (q.length > 200) throw bad("q must be at most 200 characters.");
  const limit = parseQueryInt(req.query.limit, "limit") ?? 5;
  if (limit > MAX_LIMIT) throw bad(`limit can be at most ${MAX_LIMIT}.`);
  const country = req.query.country === undefined ? "bd" : String(req.query.country).toLowerCase();
  if (!/^[a-z]{2}$/.test(country)) throw bad("country must be a 2-letter country code, e.g. bd.");

  const key = `${q.toLowerCase()}|${limit}|${country}`;
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) {
    return res.json({ success: true, count: hit.data.length, source: "cache", data: hit.data });
  }

  const params = new URLSearchParams({ q, format: "jsonv2", addressdetails: "1", limit: String(limit), countrycodes: country });
  let response;
  try {
    response = await rateLimitedFetch(`${NOMINATIM_URL}?${params}`, {
      headers: { "User-Agent": USER_AGENT, "Accept-Language": "en" }
    });
  } catch {
    throw new ApiError(502, "GEOCODER_UNAVAILABLE", "The location service could not be reached. Try again later.");
  }
  if (!response.ok) {
    throw new ApiError(502, "GEOCODER_ERROR", `The location service returned an error (HTTP ${response.status}).`);
  }

  let places;
  try {
    places = await response.json();
  } catch {
    throw new ApiError(502, "GEOCODER_ERROR", "The location service sent an unreadable response.");
  }
  if (!Array.isArray(places)) throw new ApiError(502, "GEOCODER_ERROR", "The location service sent an unexpected response.");

  const data = places.map(toLocation);
  if (cache.size >= CACHE_MAX) cache.delete(cache.keys().next().value);
  cache.set(key, { data, expires: Date.now() + CACHE_TTL_MS });
  res.json({ success: true, count: data.length, source: "nominatim", data });
}

// ================= Provider matching =================

// Price of one package for this event, or null if the package cannot serve this guest count.
function estimatePackage(pkg, provider, guests) {
  if (!pkg.isActive) return null;
  const maxGuests = pkg.maxGuests ?? provider.capacity.maxGuests ?? Infinity;
  if (guests !== undefined && (guests < pkg.minGuests || guests > maxGuests)) return null;
  const headcount = guests ?? Math.max(pkg.minGuests, provider.capacity.minGuests);
  if (headcount > maxGuests) return null;
  return packageTotal(pkg, headcount);
}

// Filters shared by both search endpoints. Each is optional here; searchEventProviders makes
// location, date, guestCount and budget required before calling this.
function parseSearchFilters(query) {
  const categoryParam = query.category;
  const { shift, area } = query;
  const categories = categoryParam === undefined || categoryParam === ""
    ? CATEGORIES
    : String(categoryParam).split(",").map((c) => c.trim()).filter(Boolean);
  for (const c of categories) {
    if (!CATEGORIES.includes(c)) throw bad(`category must be one of: ${CATEGORIES.join(", ")}.`);
  }
  if (shift !== undefined && !SHIFT_NAMES.includes(shift)) throw bad(`shift must be one of: ${SHIFT_NAMES.join(", ")}.`);
  const date = query.date === undefined ? undefined : requireDate(query.date, "date");
  if (shift !== undefined && date === undefined) throw bad("shift needs a date.");
  const guestCountRaw = query.guestCount !== undefined ? query.guestCount : query.guests;
  const guests = parseQueryInt(guestCountRaw, "guestCount");
  let budget;
  if (query.budget !== undefined) {
    budget = Number(query.budget);
    if (query.budget === "" || !Number.isFinite(budget) || budget <= 0) throw bad("budget must be a number greater than 0.");
    if (guests === undefined) throw bad("guestCount is required when budget is given, so the price can be worked out.");
  }
  // outsideCatering=true: the customer brings their own caterer, so venues and restaurants must allow it.
  const outsideCatering = parseQueryBool(query.outsideCatering, "outsideCatering");
  const preferences = parsePreferences(query.preferences);
  if (outsideCatering !== undefined && preferences.outsideCatering !== undefined && preferences.outsideCatering !== outsideCatering) {
    throw bad("outsideCatering conflicts with preferences.outsideCatering.");
  }
  if (outsideCatering !== undefined) preferences.outsideCatering = outsideCatering;
  if (area !== undefined && (typeof area !== "string" || area.trim().length < 2)) throw bad("area must be at least 2 characters.");
  const limit = parseQueryInt(query.limit, "limit");
  if (limit !== undefined && limit > MAX_SEARCH_LIMIT) throw bad(`limit must be at most ${MAX_SEARCH_LIMIT}.`);
  return { categoryParam, categories: [...new Set(categories)], shift, date, guests, budget, preferences, area, limit: limit ?? MAX_PER_CATEGORY };
}

// Matches bookable providers against the filters. With radiusKm, providers farther than that from
// searchedLocation (or with no coordinates) are left out with the reason OUT_OF_RANGE.
async function matchProviders({ categories: uniqueCategories, shift, date, guests, budget, preferences, area, limit = MAX_PER_CATEGORY }, searchedLocation, radiusKm) {
  // Only bookable providers (isBookable, #21) are ever shown to customers.
  const filter = { ...BOOKABLE_FILTER };
  if (uniqueCategories.length === 1) filter.category = uniqueCategories[0];
  if (area) {
    const pattern = new RegExp(escapeRegex(area.trim()), "i");
    filter.$or = [{ "location.area": pattern }, { "location.city": pattern }, { "location.address": pattern }];
  }
  // Read fresh on every search: only Nominatim place lookups are cached, never providers.
  const providers = (await filterBookable(await Provider.find(filter))).filter((p) => uniqueCategories.includes(p.category));
  if (date) await attachBookedSlots(providers, { date }); // booked shifts count as busy (#101)

  const byCategory = {};
  const noMatchReasons = {};
  for (const c of uniqueCategories) {
    byCategory[c] = [];
    noMatchReasons[c] = [];
  }

  for (const provider of providers) {
    const category = provider.category;
    const reasons = [];
    const hosts = HOSTING_CATEGORIES.includes(provider.category);
    const distance = searchedLocation ? distanceKm(searchedLocation, provider.location) : null;
    if (radiusKm !== undefined && (distance === null || distance > radiusKm)) reasons.push("OUT_OF_RANGE");
    if (preferences.outsideCatering === true && hosts && !provider.outsideCatering.allowed) reasons.push("OUTSIDE_CATERING_NOT_ALLOWED");

    if (guests !== undefined) {
      const { minGuests, maxGuests } = provider.capacity;
      if (maxGuests == null || guests < minGuests || guests > maxGuests) reasons.push("CAPACITY_TOO_SMALL");
    }

    let availableShifts = null;
    if (date) {
      const day = dayAvailability(provider, date, shift);
      if (!day.available) reasons.push("UNAVAILABLE_ON_DATE");
      else availableShifts = day.availableShifts;
    }

    const extraFee = preferences.outsideCatering === true && hosts ? provider.outsideCatering.fee : 0;
    const matchingPackages = [];
    for (const pkg of provider.packages) {
      const cost = estimatePackage(pkg, provider, guests);
      if (cost === null) continue;
      const estimatedTotal = cost + extraFee;
      if (budget !== undefined && estimatedTotal > budget) continue;
      matchingPackages.push({
        _id: pkg._id,
        name: pkg.name,
        pricingType: pkg.pricingType,
        price: pkg.price,
        minGuests: pkg.minGuests,
        maxGuests: pkg.maxGuests,
        estimatedTotal
      });
    }
    if (budget !== undefined && !matchingPackages.length && !reasons.includes("CAPACITY_TOO_SMALL") && !reasons.includes("UNAVAILABLE_ON_DATE")) {
      reasons.push("OVER_BUDGET");
    }

    if (reasons.length) {
      noMatchReasons[category].push(...reasons);
      continue;
    }

    matchingPackages.sort((a, b) => a.estimatedTotal - b.estimatedTotal);
    const { score: finalScore, matchedPreferences: finalMatched } = scorePreferenceMatch(provider, preferences, distance);

    byCategory[category].push({
      _id: provider._id,
      slug: provider.slug || null,
      name: provider.name,
      category: provider.category,
      description: provider.description,
      // The first profile photo, for the vendor card. Only the public url, never the Cloudinary id.
      photo: provider.photos && provider.photos.length ? provider.photos[0].url : null,
      phone: provider.phone,
      isSample: Boolean(provider.isSample),
      location: provider.location,
      capacity: provider.capacity,
      outsideCatering: provider.outsideCatering,
      availableShifts,
      outsideCateringFee: extraFee,
      lowestEstimate: matchingPackages.length ? matchingPackages[0].estimatedTotal : null,
      matchingPackages,
      distanceKm: distance,
      matchScore: finalScore,
      matchedPreferences: finalMatched
    });
  }

  const results = {};
  let count = 0;
  for (const c of uniqueCategories) {
    const list = byCategory[c];
    list.sort((a, b) =>
      (b.matchScore - a.matchScore) ||
      ((a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity)) ||
      ((a.lowestEstimate ?? Infinity) - (b.lowestEstimate ?? Infinity)) ||
      a.name.localeCompare(b.name)
    );
    results[c] = list.slice(0, limit);
    count += results[c].length;
    if (results[c].length === 0) {
      const reasons = [...new Set(noMatchReasons[c])];
      noMatchReasons[c] = reasons.length ? reasons : ["NO_MATCHING_PROVIDERS"];
    } else {
      delete noMatchReasons[c];
    }
  }

  // Each card's star rating from booking reviews, in one query for all the vendors shown.
  const shown = Object.values(results).flat();
  const ratings = await ratingsFor(shown.map((p) => p._id));
  for (const p of shown) p.rating = ratings.get(String(p._id)) || { average: null, count: 0 };

  const data = Object.values(results).flat().sort((a, b) =>
    ((a.lowestEstimate ?? Infinity) - (b.lowestEstimate ?? Infinity)) || a.name.localeCompare(b.name)
  );
  return { count, results, noMatchReasons, data };
}

function criteriaOf(filters, locationQuery) {
  const { categoryParam, categories, shift, date, guests, budget, preferences, area } = filters;
  return {
    location: locationQuery ? locationQuery.trim() : null,
    date: date ?? null,
    shift: shift ?? null,
    guestCount: guests ?? null,
    budget: budget ?? null,
    category: categories.length === CATEGORIES.length && categoryParam === undefined ? null : (categories.length === 1 ? categories[0] : categories),
    outsideCatering: preferences.outsideCatering ?? null,
    preferences,
    area: area ? area.trim() : null
  };
}

// GET /api/search/providers?location=Gulshan&category=venue&budget=300000&date=2026-12-20&guestCount=200&preferences={"halal":true}
// Public browse search (used by /vendors, #21): every filter is optional.
async function searchProviders(req, res) {
  const locationQuery = req.query.location;
  const filters = parseSearchFilters(req.query);
  if (locationQuery !== undefined && (typeof locationQuery !== "string" || locationQuery.trim().length < 2)) {
    throw bad("location must be at least 2 characters.");
  }
  const searchedLocation = locationQuery ? await geocodeLocation(locationQuery) : null;
  const matched = await matchProviders(filters, searchedLocation);
  res.json({ success: true, count: matched.count, location: searchedLocation, criteria: criteriaOf(filters, locationQuery),
    results: matched.results, noMatchReasons: matched.noMatchReasons, data: matched.data });
}

const DEFAULT_RADIUS_KM = 25;

// GET /api/search/event-providers?location=Gulshan&date=2026-12-20&guestCount=200&budget=300000&radiusKm=10
// Host-only search for one event (#98). location, date, guestCount and budget are required; the
// location must be found by Nominatim, and providers farther than radiusKm (default 25) are left out.
async function searchEventProviders(req, res) {
  const { query } = req;
  const location = typeof query.location === "string" ? query.location.trim() : "";
  if (!location) throw bad("location is required (at least 2 characters).");
  if (location.length < 2) throw bad("location must be at least 2 characters.");
  if (location.length > 200) throw bad("location must be at most 200 characters.");
  requireDate(query.date, "date");
  if (query.guestCount === undefined || query.guestCount === "") throw bad("guestCount is required (a whole number greater than 0).");
  parseQueryInt(query.guestCount, "guestCount");
  if (query.budget === undefined || query.budget === "") throw bad("budget is required (a number greater than 0).");
  let radiusKm = DEFAULT_RADIUS_KM;
  if (query.radiusKm !== undefined) {
    radiusKm = Number(query.radiusKm);
    if (query.radiusKm === "" || !Number.isFinite(radiusKm) || radiusKm <= 0) throw bad("radiusKm must be a number greater than 0.");
  }
  // `guests` is the public endpoint's alias; here only guestCount counts.
  const filters = parseSearchFilters({ ...query, guests: undefined });

  const searchedLocation = await geocodeLocation(location);
  if (!searchedLocation) {
    throw new ApiError(404, "LOCATION_NOT_FOUND", `No place matching "${location}" was found in Bangladesh. Try a more specific place, e.g. "Gulshan, Dhaka".`);
  }
  const matched = await matchProviders(filters, searchedLocation, radiusKm);
  res.json({ success: true, count: matched.count, location: searchedLocation, criteria: { ...criteriaOf(filters, location), radiusKm },
    results: matched.results, noMatchReasons: matched.noMatchReasons, data: matched.data });
}

module.exports = { searchLocations, searchProviders, searchEventProviders, clearLocationCache, DEFAULT_RADIUS_KM };
