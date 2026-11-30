// Input checks and lookups shared by the event planning (Feature 1) and
// event finance (Feature 2) controllers. Every failed check throws a 400 ApiError.
const Event = require("../models/Event");
const { ApiError } = require("./apiResponse");

function fail(message, code = "VALIDATION_ERROR") {
  throw new ApiError(400, code, message);
}

// Runs a group of reads and prefixes any error message, e.g. "menu[2]: unit is required."
function withPrefix(prefix, read) {
  try {
    return read();
  } catch (error) {
    if (error instanceof ApiError) error.message = `${prefix}: ${error.message}`;
    throw error;
  }
}

const isMissing = (v) => v === undefined || v === null || v === "";
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);

function requireObjectBody(body) {
  if (!isPlainObject(body)) fail("Request body must be a JSON object.");
  return body;
}

function rejectUnknownFields(body, allowed, hints = {}) {
  for (const key of Object.keys(body)) {
    if (hints[key]) fail(hints[key]);
    if (!allowed.includes(key)) fail(`Unknown field '${key}'. Allowed fields: ${allowed.join(", ")}.`);
  }
}

function readString(body, field, { required = false, min = 1, max = 200 } = {}) {
  const value = body[field];
  if (isMissing(value)) {
    if (required) fail(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== "string") fail(`${field} must be text.`);
  const text = value.trim();
  if (text.length < min || text.length > max) fail(`${field} must be ${min} to ${max} characters long.`);
  return text;
}

function readNumber(body, field, { required = false, min = -Infinity, max = Infinity, integer = false, positive = false } = {}) {
  const value = body[field];
  if (isMissing(value)) {
    if (required) fail(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== "number" || !Number.isFinite(value)) fail(`${field} must be a number.`);
  if (integer && !Number.isInteger(value)) fail(`${field} must be a whole number.`);
  if (positive && !(value > 0)) fail(`${field} must be greater than 0.`);
  if (value < min || value > max) fail(`${field} must be between ${min} and ${max}.`);
  return value;
}

// Taka amounts: positive, at most 2 decimal places.
function readMoney(body, field, { required = false, allowZero = false } = {}) {
  const value = readNumber(body, field, { required, min: 0, max: 1e9, positive: !allowZero });
  if (value !== undefined && Math.abs(value * 100 - Math.round(value * 100)) > 1e-6) {
    fail(`${field} can have at most 2 decimal places.`);
  }
  return value;
}

function readDate(body, field, { required = false, future = false } = {}) {
  const value = body[field];
  if (isMissing(value)) {
    if (required) fail(`${field} is required.`);
    return undefined;
  }
  const date = typeof value === "string" || typeof value === "number" ? new Date(value) : new Date(NaN);
  if (Number.isNaN(date.getTime())) fail(`${field} must be a valid date, e.g. 2026-12-20T18:00:00+06:00.`);
  if (future && date <= new Date()) fail(`${field} must be in the future.`);
  return date;
}

function readEnum(body, field, values, { required = false } = {}) {
  const value = body[field];
  if (isMissing(value)) {
    if (required) fail(`${field} is required.`);
    return undefined;
  }
  if (!values.includes(value)) fail(`${field} must be one of: ${values.join(", ")}.`);
  return value;
}

// An optional true/false flag, e.g. confirmDuplicate. Missing means false.
function readBoolean(body, field) {
  const value = body[field];
  if (isMissing(value)) return false;
  if (typeof value !== "boolean") fail(`${field} must be true or false.`);
  return value;
}

function readStringArray(body, field, { required = false, minItems = 0, maxItems = 20, maxLength = 120, values = null } = {}) {
  const value = body[field];
  if (value === undefined || value === null) {
    if (required) fail(`${field} is required.`);
    return undefined;
  }
  if (!Array.isArray(value)) fail(`${field} must be a list.`);
  if (value.length < minItems || value.length > maxItems) fail(`${field} must have ${minItems} to ${maxItems} items.`);
  const items = value.map((item) => {
    if (typeof item !== "string" || !item.trim() || item.trim().length > maxLength) {
      fail(`Every item in ${field} must be text of up to ${maxLength} characters.`);
    }
    return item.trim();
  });
  if (values) {
    const bad = items.find((item) => !values.includes(item));
    if (bad) fail(`'${bad}' is not allowed in ${field}. Use: ${values.join(", ")}.`);
  }
  if (new Set(items.map((i) => i.toLowerCase())).size !== items.length) fail(`${field} must not repeat an item.`);
  return items;
}

// For ?status=... style filters.
function readQueryEnum(query, field, values) {
  const value = query[field];
  if (value === undefined) return undefined;
  if (typeof value !== "string" || !values.includes(value)) fail(`Invalid ${field}. Use one of: ${values.join(", ")}.`);
  return value;
}

async function findEvent(id) {
  const event = await Event.findById(id);
  if (!event) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  return event;
}

// The one place that decides who may view and manage an event. Today only its owner (a host) can.
// To let co-organizers in later, change only this function.
function canManageEvent(user, event) {
  return Boolean(user && user.role === "host" && event && event.owner && event.owner.equals(user._id));
}

// Route middleware for /api/events/:id/... . Runs after the login + host check.
// Someone else's event answers 404, exactly like a missing one, so its existence isn't revealed.
async function requireEventOwner(req, res, next) {
  try {
    const event = await Event.findById(req.params.id).select("owner");
    if (!canManageEvent(req.user, event)) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
    next();
  } catch (error) {
    next(error);
  }
}

// Saves an event read earlier; if another request changed it in between, answer 409 instead of overwriting.
async function saveEvent(event) {
  try {
    return await event.save();
  } catch (error) {
    if (error.name === "VersionError") {
      throw new ApiError(409, "EVENT_CHANGED", "The event was changed by another request. Reload it and try again.");
    }
    throw error;
  }
}

const toCents = (amount) => Math.round(amount * 100);
const fromCents = (cents) => Math.round(cents) / 100;

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

module.exports = {
  fail,
  withPrefix,
  isPlainObject,
  requireObjectBody,
  rejectUnknownFields,
  readString,
  readNumber,
  readMoney,
  readDate,
  readEnum,
  readBoolean,
  readStringArray,
  readQueryEnum,
  findEvent,
  canManageEvent,
  requireEventOwner,
  saveEvent,
  toCents,
  fromCents,
  escapeRegex
};
