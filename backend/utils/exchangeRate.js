// The USD -> BDT exchange rate, set by an admin (#77). Plans are priced in USD; people pay in BDT
// through the shared checkout (#78), which saves the rate it used on each Payment (rateUsed), so a
// later change never alters an old payment.
//
//   const { usdToBdt } = require("../utils/exchangeRate");
//   const { amountBdt, rateUsed } = await usdToBdt(plan.priceUsd);
//   await checkout.startCheckout({ user, purpose: "subscription", refId, amountBdt, rateUsed, productName });
//
// Until an admin sets a rate, the default is USD_TO_BDT_RATE from .env, else DEFAULT_RATE.
const ExchangeRate = require("../models/ExchangeRate");
const ExchangeRateHistory = require("../models/ExchangeRateHistory");
const { ApiError } = require("./apiResponse");

const KEY = "USD_BDT";
const DEFAULT_RATE = 122;
// Sanity limits, so a typo (0, 12200, 1.22) can't reach the payment page.
const MIN_RATE = 1;
const MAX_RATE = 1000;
const MAX_DECIMALS = 4;

// Why `value` isn't a usable rate, or null if it is. Only real JSON numbers count ("122" is refused).
function rateProblem(value) {
  if (value === undefined || value === null || value === "") return "Enter the rate: how many BDT one USD costs.";
  if (typeof value !== "number" || !Number.isFinite(value)) return "The rate must be a number, e.g. 122.5.";
  if (value <= 0) return "The rate must be more than 0.";
  if (value < MIN_RATE || value > MAX_RATE) return `The rate must be between ${MIN_RATE} and ${MAX_RATE} BDT per USD.`;
  const scaled = value * 10 ** MAX_DECIMALS;
  if (Math.abs(Math.round(scaled) - scaled) > 1e-6) return `The rate can have at most ${MAX_DECIMALS} decimals.`;
  return null;
}

// Throws 400 VALIDATION_ERROR unless `value` is a usable rate. Returns it.
function validateRate(value) {
  const problem = rateProblem(value);
  if (problem) throw new ApiError(400, "VALIDATION_ERROR", problem);
  return value;
}

// USD_TO_BDT_RATE from .env if it is a usable rate, otherwise DEFAULT_RATE.
function defaultRate() {
  const raw = (process.env.USD_TO_BDT_RATE || "").trim();
  if (!raw) return DEFAULT_RATE;
  const value = Number(raw);
  if (rateProblem(value)) {
    console.warn(`USD_TO_BDT_RATE="${raw}" isn't a usable rate; using ${DEFAULT_RATE}.`);
    return DEFAULT_RATE;
  }
  return value;
}

// The rate in use and where it came from: { rate, source: "admin" | "default", updatedAt, updatedBy }.
async function getRateInfo() {
  const doc = await ExchangeRate.findOne({ key: KEY }).lean();
  if (!doc) return { rate: defaultRate(), source: "default", updatedAt: null, updatedBy: null };
  return { rate: doc.rate, source: "admin", updatedAt: doc.updatedAt, updatedBy: doc.updatedBy };
}

// How many BDT one USD costs right now. Stable: #78 / #80 rely on this signature.
async function getCurrentRate() {
  return (await getRateInfo()).rate;
}

// Converts a USD price to what the checkout needs: { amountBdt (2 decimals), rateUsed }.
async function usdToBdt(amountUsd) {
  if (typeof amountUsd !== "number" || !Number.isFinite(amountUsd) || amountUsd < 0) {
    throw new Error("usdToBdt: amountUsd must be a non-negative number");
  }
  const rateUsed = await getCurrentRate();
  return { amountBdt: Math.round(amountUsd * rateUsed * 100) / 100, rateUsed };
}

// An admin sets a new rate. Saves it and one history row (old rate, new rate, admin, time).
// The old rate is read and replaced in one atomic step, so two admins saving at once each record
// the rate they actually replaced. Returns { rate, source, updatedAt, updatedBy, history }.
async function setRate({ rate, adminId }) {
  validateRate(rate);
  if (!adminId) throw new Error("setRate: adminId is required");
  const fallback = defaultRate();
  const previous = await ExchangeRate.findOneAndUpdate(
    { key: KEY },
    { $set: { rate, updatedBy: adminId } },
    { upsert: true, new: false, setDefaultsOnInsert: true }
  ).lean();
  const history = await ExchangeRateHistory.create({
    oldRate: previous ? previous.rate : fallback,
    oldSource: previous ? "admin" : "default",
    newRate: rate,
    admin: adminId
  });
  return { ...(await getRateInfo()), history };
}

// The latest changes, newest first, with the admin's name.
async function listHistory({ limit = 20 } = {}) {
  const n = Math.min(Math.max(Number.parseInt(limit, 10) || 20, 1), 100);
  return ExchangeRateHistory.find().sort({ changedAt: -1, _id: -1 }).limit(n).populate("admin", "name email").lean();
}

module.exports = {
  getCurrentRate,
  getRateInfo,
  usdToBdt,
  setRate,
  listHistory,
  validateRate,
  rateProblem,
  defaultRate,
  DEFAULT_RATE,
  MIN_RATE,
  MAX_RATE,
  MAX_DECIMALS
};
