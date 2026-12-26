// Provider quotations (#101, Module 3). Hosts ask bookable vendors for a price for one of their
// events, compare the answers, ask for revisions and approve one version. Vendors answer for their
// own provider. Admins can read everything. Someone else's quotation answers 404, like a missing one.
// The rules (transition table, history, expiry) are in utils/quotations.js and models/Quotation.js.
const mongoose = require("mongoose");
const Quotation = require("../models/Quotation");
const Provider = require("../models/Provider");
const Event = require("../models/Event");
const { ApiError } = require("../utils/apiResponse");
const { isBookable } = require("../middleware/providerAccess");
const { isAvailable, isValidDateString, todayInDhaka } = require("../utils/availability");
const { packageTotal } = require("../utils/packagePrice");
const { attachBookedSlots } = require("../utils/bookings");
const {
  requireObjectBody, rejectUnknownFields, readString, readNumber, readEnum, readStringArray, readQueryEnum, canManageEvent, fail
} = require("../utils/eventHelpers");
const { changeStatus, expireStale, notifySafely, toView, byPrice } = require("../utils/quotations");

const { QUOTATION_STATUSES, MAX_GUESTS, MAX_NOTE, MAX_INCLUSIONS, MAX_PRICE } = Quotation;
const { SHIFT_NAMES, CATEGORIES } = Provider;
const { LOCKED_STATUSES } = Event;
const LIST_LIMIT = 200;
const POPULATE = [
  { path: "event", select: "title eventDate" },
  { path: "provider", select: "name category slug" },
  { path: "host", select: "name" },
  { path: "history.actor", select: "name" }
];

const notFound = () => new ApiError(404, "QUOTATION_NOT_FOUND", "Quotation not found.");

// Reads a 24-character id from the body or URL, or answers 400.
function readId(value, field) {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value) || !/^[0-9a-fA-F]{24}$/.test(value)) fail(`${field} must be a valid id.`);
  return value;
}

// A "YYYY-MM-DD" Dhaka day that is today or later, or answers 400.
function readFutureDay(body, field) {
  const value = body[field];
  if (!isValidDateString(value)) fail(`${field} must be a date like 2026-12-20.`);
  if (value < todayInDhaka()) fail(`${field} can't be in the past.`);
  return value;
}

// The vendor's own provider, or null.
const providerOwnedBy = (user) => Provider.findOne({ owner: user._id }).select("_id owner name");

// Loads a quotation the user may see: its host, the vendor who owns its provider, or an admin.
// Everyone else (and a missing one) gets 404.
async function loadVisible(req) {
  const id = req.params.id;
  if (!mongoose.isValidObjectId(id) || !/^[0-9a-fA-F]{24}$/.test(id)) throw notFound();
  await expireStale({ _id: id });
  const quotation = await Quotation.findById(id);
  if (!quotation) throw notFound();
  const { user } = req;
  if (user.role === "admin") return quotation;
  if (user.role === "host" && quotation.host.equals(user._id)) return quotation;
  if (user.role === "vendor") {
    const provider = await providerOwnedBy(user);
    if (provider && quotation.provider.equals(provider._id)) return quotation;
  }
  throw notFound();
}

// loadVisible for actions: only its host or its vendor may change a quotation.
async function loadForAction(req) {
  const quotation = await loadVisible(req);
  if (req.user.role === "admin") throw new ApiError(403, "FORBIDDEN", "Admins can read quotations but not change them.");
  return quotation;
}

// Sends one quotation back, with names filled in.
async function sendQuotation(res, quotation, status = 200, message) {
  const full = await Quotation.findById(quotation._id).populate(POPULATE);
  res.status(status).json({ success: true, ...(message ? { message } : {}), data: toView(full) });
}

// The owner of the quotation's provider (for notifications).
async function vendorUserOf(quotation) {
  const provider = await Provider.findById(quotation.provider).select("owner name");
  return provider ? provider.owner : null;
}

// POST /api/quotations (host) { eventId, providerId, packageId?, date, shift, guestCount, notes? }
async function createQuotation(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["eventId", "providerId", "packageId", "date", "shift", "guestCount", "notes"]);
  const eventId = readId(body.eventId, "eventId");
  const providerId = readId(body.providerId, "providerId");
  const packageId = body.packageId === undefined || body.packageId === null || body.packageId === "" ? null : readId(body.packageId, "packageId");
  const date = readFutureDay(body, "date");
  const shift = readEnum(body, "shift", SHIFT_NAMES, { required: true });
  const guestCount = readNumber(body, "guestCount", { required: true, integer: true, min: 1, max: MAX_GUESTS });
  const notes = readString(body, "notes", { max: MAX_NOTE }) || "";

  const event = await Event.findById(eventId).select("owner title status");
  if (!canManageEvent(req.user, event)) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  if (LOCKED_STATUSES.includes(event.status)) throw new ApiError(409, "EVENT_LOCKED", `This event is ${event.status}, so it can't get new quotations.`);

  const provider = await Provider.findById(providerId).populate("owner", "status");
  if (!provider) throw new ApiError(404, "PROVIDER_NOT_FOUND", "Provider not found.");
  if (!isBookable(provider)) throw new ApiError(409, "VENDOR_NOT_BOOKABLE", "This vendor can't take quotation requests right now.");
  const { minGuests, maxGuests } = provider.capacity || {};
  if ((minGuests && guestCount < minGuests) || (maxGuests && guestCount > maxGuests)) {
    throw new ApiError(409, "GUESTS_OUT_OF_RANGE", `This vendor takes ${minGuests || 1} to ${maxGuests || "any number of"} guests.`);
  }
  await attachBookedSlots(provider, { date }); // a booked day and shift can't be quoted (#101)
  if (!isAvailable(provider, date, shift)) throw new ApiError(409, "PROVIDER_NOT_AVAILABLE", "This vendor isn't available on that day and shift.");

  let pkg = { id: null };
  if (packageId) {
    const found = provider.packages.find((p) => String(p._id) === packageId && p.isActive);
    if (!found) throw new ApiError(404, "PACKAGE_NOT_FOUND", "That package isn't offered by this vendor.");
    if (guestCount < (found.minGuests || 1) || (found.maxGuests && guestCount > found.maxGuests)) {
      throw new ApiError(409, "GUESTS_OUT_OF_RANGE", `The ${found.name} package is for ${found.minGuests || 1} to ${found.maxGuests || "any number of"} guests.`);
    }
    pkg = { id: found._id, name: found.name, pricingType: found.pricingType, price: found.price, estimate: packageTotal(found, guestCount) };
  }

  // PLAN CHECK (#76): when plan limits apply to quotation requests, check the host's plan here,
  // before the quotation is created. Plan code is intentionally not imported yet.

  let quotation;
  try {
    quotation = await Quotation.create({
      host: req.user._id,
      event: event._id,
      provider: provider._id,
      category: provider.category,
      package: pkg,
      date,
      shift,
      guestCount,
      notes,
      history: [{ action: "requested", from: null, to: "requested", actor: req.user._id, actorRole: req.user.role, note: notes }]
    });
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, "QUOTATION_ALREADY_OPEN", "You already have an open quotation with this vendor for this event.");
    throw error;
  }
  await notifySafely(provider.owner._id, `${req.user.name} asked for a quotation for "${event.title}" on ${date} (${shift}, ${guestCount} guests).`);
  await sendQuotation(res, quotation, 201, "Quotation requested.");
}

// GET /api/quotations?event=&category=&status=
// Hosts see their own (sorted by price when one event is chosen, for comparing), vendors see
// their provider's, admins see all.
async function listQuotations(req, res) {
  const status = readQueryEnum(req.query, "status", QUOTATION_STATUSES);
  const category = readQueryEnum(req.query, "category", CATEGORIES);
  const filter = {};
  if (req.query.event !== undefined) filter.event = readId(req.query.event, "event");
  if (status) filter.status = status;
  if (category) filter.category = category;

  if (req.user.role === "host") {
    filter.host = req.user._id;
    if (filter.event) {
      const event = await Event.findById(filter.event).select("owner");
      if (!canManageEvent(req.user, event)) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
    }
  } else if (req.user.role === "vendor") {
    const provider = await providerOwnedBy(req.user);
    if (!provider) return res.json({ success: true, count: 0, data: [] });
    filter.provider = provider._id;
  }

  const scope = { ...filter };
  delete scope.status; // expire first, so a ?status=quoted filter doesn't show expired quotes
  await expireStale(scope);
  const rows = await Quotation.find(filter).sort({ updatedAt: -1 }).limit(LIST_LIMIT).populate(POPULATE);
  const data = rows.map(toView);
  if (filter.event) data.sort(byPrice);
  res.json({ success: true, count: data.length, data });
}

// GET /api/quotations/:id
async function getQuotation(req, res) {
  await sendQuotation(res, await loadVisible(req));
}

// POST /api/quotations/:id/quote (vendor) { price, inclusions?, validUntil, note? }
// The first answer is version 1; an answer to a revision request is the next version.
async function sendQuote(req, res) {
  const quotation = await loadForAction(req);
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["price", "inclusions", "validUntil", "note"]);
  const price = readNumber(body, "price", { required: true, integer: true, min: 0, max: MAX_PRICE });
  const inclusions = readStringArray(body, "inclusions", { maxItems: MAX_INCLUSIONS, maxLength: 100 }) || [];
  const validUntil = readFutureDay(body, "validUntil");
  if (validUntil > quotation.date) fail("validUntil can't be after the event day.");
  const note = readString(body, "note", { max: MAX_NOTE }) || "";

  const version = quotation.currentVersion + 1;
  const updated = await changeStatus(quotation, {
    to: "quoted",
    action: version === 1 ? "quoted" : "revised",
    user: req.user,
    version,
    note,
    set: { currentVersion: version, validUntil, revisionRequestNote: "" },
    push: { revisions: { version, price, inclusions, validUntil, note, requestNote: quotation.revisionRequestNote } }
  });
  const what = version === 1 ? "sent a quotation" : `sent revision ${version}`;
  await notifySafely(updated.host, `A vendor ${what}: BDT ${price}, valid until ${validUntil}.`);
  await sendQuotation(res, updated, 200, version === 1 ? "Quotation sent." : `Revision ${version} sent.`);
}

// POST /api/quotations/:id/revision-request (host) { note }
async function requestRevision(req, res) {
  const quotation = await loadForAction(req);
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["note"]);
  const note = readString(body, "note", { required: true, max: MAX_NOTE });
  const updated = await changeStatus(quotation, {
    to: "revision_requested", action: "revision_requested", user: req.user, version: quotation.currentVersion, note, set: { revisionRequestNote: note }
  });
  const vendor = await vendorUserOf(updated);
  if (vendor) await notifySafely(vendor, `${req.user.name} asked for a revision of quotation version ${quotation.currentVersion}: ${note}`);
  await sendQuotation(res, updated, 200, "Revision requested.");
}

// POST /api/quotations/:id/approve (host) { version }
// Only the latest version can be approved, while it is still valid and the vendor still bookable.
async function approveQuotation(req, res) {
  const quotation = await loadForAction(req);
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["version"]);
  const version = readNumber(body, "version", { required: true, integer: true, min: 1 });
  if (quotation.status === "quoted" && version !== quotation.currentVersion) {
    throw new ApiError(409, "NOT_LATEST_VERSION", `Only the latest version (${quotation.currentVersion}) can be approved.`);
  }
  if (quotation.status === "quoted") {
    const provider = await Provider.findById(quotation.provider).populate("owner", "status");
    if (!isBookable(provider)) throw new ApiError(409, "VENDOR_NOT_BOOKABLE", "This vendor can't be booked right now.");
  }
  const updated = await changeStatus(quotation, {
    to: "approved", action: "approved", user: req.user, version, set: { approvedVersion: version, approvedAt: new Date() }
  });
  const vendor = await vendorUserOf(updated);
  if (vendor) await notifySafely(vendor, `${req.user.name} approved your quotation version ${version} for ${updated.date}.`);
  await sendQuotation(res, updated, 200, `Version ${version} approved.`);
}

// POST /api/quotations/:id/reject (host or vendor) { reason? }
// The vendor declines a request or a revision; the host turns down a quote.
async function rejectQuotation(req, res) {
  const quotation = await loadForAction(req);
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason"]);
  const reason = readString(body, "reason", { max: MAX_NOTE }) || "";
  const byVendor = req.user.role === "vendor";
  const allowedFrom = byVendor ? ["requested", "revision_requested"] : ["quoted"];
  if (!allowedFrom.includes(quotation.status)) {
    throw new ApiError(409, "INVALID_TRANSITION", byVendor ? "You can only decline a request or a revision request." : "You can only reject a quotation that has a quote.");
  }
  const updated = await changeStatus(quotation, { to: "rejected", action: "rejected", user: req.user, version: quotation.currentVersion || null, note: reason });
  const suffix = reason ? `: ${reason}` : ".";
  if (byVendor) await notifySafely(updated.host, `A vendor declined your quotation request for ${updated.date}${suffix}`);
  else {
    const vendor = await vendorUserOf(updated);
    if (vendor) await notifySafely(vendor, `${req.user.name} rejected your quotation for ${updated.date}${suffix}`);
  }
  await sendQuotation(res, updated, 200, "Quotation rejected.");
}

// POST /api/quotations/:id/withdraw (host) { reason? }
async function withdrawQuotation(req, res) {
  const quotation = await loadForAction(req);
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason"]);
  const reason = readString(body, "reason", { max: MAX_NOTE }) || "";
  const updated = await changeStatus(quotation, { to: "withdrawn", action: "withdrawn", user: req.user, version: quotation.currentVersion || null, note: reason });
  const vendor = await vendorUserOf(updated);
  if (vendor) await notifySafely(vendor, `${req.user.name} withdrew their quotation request for ${updated.date}.`);
  await sendQuotation(res, updated, 200, "Quotation withdrawn.");
}

module.exports = {
  createQuotation,
  listQuotations,
  getQuotation,
  sendQuote,
  requestRevision,
  approveQuotation,
  rejectQuotation,
  withdrawQuotation
};
