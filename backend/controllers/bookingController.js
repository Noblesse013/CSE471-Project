// Bookings (#101, Module 3). Hosts book a bookable provider for one of their events, from an
// approved quotation or straight from a package. Vendors confirm or decline. Host or vendor can
// cancel with a reason, and complete the booking once its day has passed. Admins can read
// everything. Someone else's booking answers 404, like a missing one.
// The rules (transition table, history, booked slots) are in utils/bookings.js and models/Booking.js.
const mongoose = require("mongoose");
const Booking = require("../models/Booking");
const Quotation = require("../models/Quotation");
const Provider = require("../models/Provider");
const Event = require("../models/Event");
const { ApiError } = require("../utils/apiResponse");
const { isBookable } = require("../middleware/providerAccess");
const { isAvailable, isValidDateString, todayInDhaka } = require("../utils/availability");
const { packageTotal } = require("../utils/packagePrice");
const {
  requireObjectBody, rejectUnknownFields, readString, readNumber, readEnum, readQueryEnum, canManageEvent, fail
} = require("../utils/eventHelpers");
const { changeStatus, attachBookedSlots, notifySafely, toView } = require("../utils/bookings");
const { startDepositCheckout } = require("../utils/bookingDepositPayments");
const BookingReview = require("../models/BookingReview");
const { readReference } = require("../utils/slugs");
const { reviewView } = require("../utils/bookingReviews");

const { BOOKING_STATUSES, MAX_GUESTS, MAX_NOTE, holdsSlotFor } = Booking;
const { SHIFT_NAMES } = Provider;
const { LOCKED_STATUSES } = Event;
const LIST_LIMIT = 200;
const POPULATE = [
  { path: "event", select: "title eventDate" },
  { path: "provider", select: "name category slug" },
  { path: "host", select: "name" },
  { path: "history.actor", select: "name" },
  { path: "cancellation.by", select: "name" }
];

const notFound = () => new ApiError(404, "BOOKING_NOT_FOUND", "Booking not found.");
const isObjectId = (value) => typeof value === "string" && /^[0-9a-fA-F]{24}$/.test(value) && mongoose.isValidObjectId(value);

// Reads a 24-character id from the body, or answers 400.
function readId(value, field) {
  if (!isObjectId(value)) fail(`${field} must be a valid id.`);
  return value;
}

// The vendor's own provider, or null.
const providerOwnedBy = (user) => Provider.findOne({ owner: user._id }).select("_id owner name");

// Loads a booking the user may see: its host, the vendor who owns its provider, or an admin.
// Everyone else (and a missing one) gets 404. The routes let only hosts and vendors change one.
async function loadVisible(req) {
  // :id is the booking's id or its reference (BK-2026-7F3K9Q).
  const reference = readReference(req.params.id);
  if (!reference && !isObjectId(req.params.id)) throw notFound();
  const booking = reference ? await Booking.findOne({ reference }) : await Booking.findById(req.params.id);
  if (!booking) throw notFound();
  const { user } = req;
  if (user.role === "admin") return booking;
  if (user.role === "host" && booking.host.equals(user._id)) return booking;
  if (user.role === "vendor") {
    const provider = await providerOwnedBy(user);
    if (provider && booking.provider.equals(provider._id)) return booking;
  }
  throw notFound();
}

// Sends one booking back, with names filled in.
async function sendBooking(res, booking, status = 200, message) {
  const full = await Booking.findById(booking._id).populate(POPULATE);
  res.status(status).json({ success: true, ...(message ? { message } : {}), data: toView(full) });
}

// The owner of the booking's provider (for notifications).
async function vendorUserOf(booking) {
  const provider = await Provider.findById(booking.provider).select("owner");
  return provider ? provider.owner : null;
}

// The host's own event that can still be booked for, or 404 / 409.
async function bookableEvent(user, eventId) {
  const event = await Event.findById(eventId).select("owner title status");
  if (!canManageEvent(user, event)) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  if (LOCKED_STATUSES.includes(event.status)) throw new ApiError(409, "EVENT_LOCKED", `This event is ${event.status}, so it can't get new bookings.`);
  return event;
}

// The provider, if it can be booked for this day, shift and guest count; 404 / 409 otherwise.
// Checks isBookable, capacity, blackout days, switched-off shifts and existing bookings.
async function checkedProvider(providerId, { date, shift, guestCount }) {
  const provider = await Provider.findById(providerId).populate("owner", "status");
  if (!provider) throw new ApiError(404, "PROVIDER_NOT_FOUND", "Provider not found.");
  if (!isBookable(provider)) throw new ApiError(409, "VENDOR_NOT_BOOKABLE", "This vendor can't be booked right now.");
  const { minGuests, maxGuests } = provider.capacity || {};
  if ((minGuests && guestCount < minGuests) || (maxGuests && guestCount > maxGuests)) {
    throw new ApiError(409, "GUESTS_OUT_OF_RANGE", `This vendor takes ${minGuests || 1} to ${maxGuests || "any number of"} guests.`);
  }
  if (date < todayInDhaka()) throw new ApiError(409, "DATE_PASSED", "That day has already passed.");
  await attachBookedSlots(provider, { date });
  if (!isAvailable(provider, date, shift)) {
    const booked = provider.bookedSlots.some((s) => s.date === date && s.shift === shift);
    throw booked
      ? new ApiError(409, "SLOT_TAKEN", "This vendor is already booked for that day and shift.")
      : new ApiError(409, "PROVIDER_NOT_AVAILABLE", "This vendor isn't available on that day and shift.");
  }
  return provider;
}

// What to book from an approved quotation: everything, including the price, comes from it.
async function fromQuotation(user, quotationId) {
  const quotation = await Quotation.findById(quotationId);
  if (!quotation || !quotation.host.equals(user._id)) throw new ApiError(404, "QUOTATION_NOT_FOUND", "Quotation not found.");
  if (quotation.status !== "approved") throw new ApiError(409, "QUOTATION_NOT_APPROVED", "Only an approved quotation can be booked.");
  const version = quotation.revisions.find((r) => r.version === quotation.approvedVersion);
  return {
    eventId: quotation.event,
    providerId: quotation.provider,
    date: quotation.date,
    shift: quotation.shift,
    guestCount: quotation.guestCount,
    price: version.price,
    quotation: quotation._id,
    quotationVersion: version.version,
    packageInfo: quotation.package && quotation.package.id ? { id: quotation.package.id, name: quotation.package.name } : { id: null },
    notes: quotation.notes
  };
}

// What to book straight from a package: the price is the package total for the guest count.
function fromPackage(body) {
  const date = body.date;
  if (!isValidDateString(date)) fail("date must be a date like 2026-12-20.");
  return {
    eventId: readId(body.eventId, "eventId"),
    providerId: readId(body.providerId, "providerId"),
    packageId: readId(body.packageId, "packageId"),
    date,
    shift: readEnum(body, "shift", SHIFT_NAMES, { required: true }),
    guestCount: readNumber(body, "guestCount", { required: true, integer: true, min: 1, max: MAX_GUESTS }),
    notes: readString(body, "notes", { max: MAX_NOTE }) || ""
  };
}

// POST /api/bookings (host)
//   { quotationId }                                                       from an approved quotation
//   { eventId, providerId, packageId, date, shift, guestCount, notes? }   straight from a package
// The price is never taken from the browser.
async function createBooking(req, res) {
  const body = requireObjectBody(req.body);
  const viaQuotation = body.quotationId !== undefined;
  rejectUnknownFields(body, viaQuotation ? ["quotationId"] : ["eventId", "providerId", "packageId", "date", "shift", "guestCount", "notes"]);
  const plan = viaQuotation ? await fromQuotation(req.user, readId(body.quotationId, "quotationId")) : fromPackage(body);

  const event = await bookableEvent(req.user, plan.eventId);
  const provider = await checkedProvider(plan.providerId, plan);
  let { price, packageInfo } = plan;
  if (!viaQuotation) {
    const pkg = provider.packages.find((p) => String(p._id) === plan.packageId && p.isActive);
    if (!pkg) throw new ApiError(404, "PACKAGE_NOT_FOUND", "That package isn't offered by this vendor.");
    if (plan.guestCount < (pkg.minGuests || 1) || (pkg.maxGuests && plan.guestCount > pkg.maxGuests)) {
      throw new ApiError(409, "GUESTS_OUT_OF_RANGE", `The ${pkg.name} package is for ${pkg.minGuests || 1} to ${pkg.maxGuests || "any number of"} guests.`);
    }
    price = packageTotal(pkg, plan.guestCount);
    packageInfo = { id: pkg._id, name: pkg.name };
  }

  // PLAN CHECK (#76): when plan limits apply to bookings, check the host's plan here, before the
  // booking is created. Plan code is intentionally not imported yet.

  let booking;
  // A new reference is drawn if one clashes with another booking's (very rare).
  for (let attempt = 0; !booking; attempt += 1) try {
    booking = await Booking.create({
      host: req.user._id,
      provider: provider._id,
      event: event._id,
      quotation: plan.quotation || null,
      quotationVersion: plan.quotationVersion || null,
      category: provider.category,
      package: packageInfo,
      date: plan.date,
      shift: plan.shift,
      guestCount: plan.guestCount,
      price,
      notes: plan.notes,
      holdsSlot: holdsSlotFor(provider.category),
      history: [{ action: "created", from: null, to: "pending", actor: req.user._id, actorRole: req.user.role, note: plan.notes }]
    });
  } catch (error) {
    if (error.code === 11000 && error.keyPattern && error.keyPattern.reference && attempt < 4) continue;
    if (error.code === 11000 && error.keyPattern && error.keyPattern.quotation) {
      throw new ApiError(409, "QUOTATION_ALREADY_BOOKED", "This quotation already has an active booking.");
    }
    if (error.code === 11000) throw new ApiError(409, "SLOT_TAKEN", "This vendor is already booked for that day and shift.");
    throw error;
  }
  await notifySafely(provider.owner._id, `${req.user.name} booked you for "${event.title}" on ${plan.date} (${plan.shift}, ${plan.guestCount} guests). Please confirm or decline.`);
  await sendBooking(res, booking, 201, "Booking requested.");
}

// GET /api/bookings?status=&event=
// Hosts see their own, vendors their provider's, admins all. Newest first.
async function listBookings(req, res) {
  const status = readQueryEnum(req.query, "status", BOOKING_STATUSES);
  const filter = {};
  if (status) filter.status = status;
  if (req.query.event !== undefined) filter.event = readId(req.query.event, "event");
  if (req.user.role === "host") filter.host = req.user._id;
  else if (req.user.role === "vendor") {
    const provider = await providerOwnedBy(req.user);
    if (!provider) return res.json({ success: true, count: 0, data: [] });
    filter.provider = provider._id;
  }
  const rows = await Booking.find(filter).sort({ createdAt: -1 }).limit(LIST_LIMIT).populate(POPULATE);
  res.json({ success: true, count: rows.length, data: rows.map(toView) });
}

// GET /api/bookings/:id
async function getBooking(req, res) {
  await sendBooking(res, await loadVisible(req));
}

// Reads the required cancellation reason.
function readReason(req) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason"]);
  return readString(body, "reason", { required: true, max: MAX_NOTE });
}

// The fields saved when a booking is cancelled or declined: who, when and why.
const cancellationOf = (user, reason) => ({ cancellation: { by: user._id, role: user.role, reason, at: new Date() } });

// POST /api/bookings/:id/confirm (vendor)
async function confirmBooking(req, res) {
  const booking = await loadVisible(req);
  const provider = await Provider.findById(booking.provider).populate("owner", "status");
  if (booking.status === "pending" && !isBookable(provider)) throw new ApiError(409, "VENDOR_NOT_BOOKABLE", "Your profile can't take bookings right now.");
  const updated = await changeStatus(booking, { to: "confirmed", action: "confirmed", user: req.user, set: { confirmedAt: new Date() } });
  await notifySafely(updated.host, `Your booking with ${provider.name} on ${updated.date} (${updated.shift}) is confirmed.`);
  await sendBooking(res, updated, 200, "Booking confirmed.");
}

// POST /api/bookings/:id/decline (vendor) { reason }: turns down a pending booking.
async function declineBooking(req, res) {
  const booking = await loadVisible(req);
  const reason = readReason(req);
  if (booking.status !== "pending") throw new ApiError(409, "INVALID_TRANSITION", "Only a pending booking can be declined. Cancel a confirmed one instead.");
  const updated = await changeStatus(booking, { to: "cancelled", action: "declined", user: req.user, note: reason, set: cancellationOf(req.user, reason) });
  await notifySafely(updated.host, `Your booking request for ${updated.date} was declined: ${reason}`);
  await sendBooking(res, updated, 200, "Booking declined.");
}

// POST /api/bookings/:id/cancel (host or vendor) { reason }: frees the day and shift.
async function cancelBooking(req, res) {
  const booking = await loadVisible(req);
  const reason = readReason(req);
  const updated = await changeStatus(booking, { to: "cancelled", action: "cancelled", user: req.user, note: reason, set: cancellationOf(req.user, reason) });
  const other = req.user.role === "host" ? await vendorUserOf(updated) : updated.host;
  if (other) await notifySafely(other, `${req.user.name} cancelled the booking for ${updated.date} (${updated.shift}): ${reason}`);
  await sendBooking(res, updated, 200, "Booking cancelled.");
}

// POST /api/bookings/:id/complete (host or vendor): only a confirmed booking whose day has passed.
async function completeBooking(req, res) {
  const booking = await loadVisible(req);
  if (booking.status === "confirmed" && booking.date >= todayInDhaka()) {
    throw new ApiError(409, "TOO_EARLY", "A booking can be completed only after its day has passed.");
  }
  const updated = await changeStatus(booking, { to: "completed", action: "completed", user: req.user, set: { completedAt: new Date() } });
  await sendBooking(res, updated, 200, "Booking completed.");
}

// POST /api/bookings/:id/deposit (host): opens the deposit payment page for the host's own booking.
// The amount is worked out on the server; the browser sends nothing.
async function startDeposit(req, res) {
  rejectUnknownFields(req.body || {}, []);
  const booking = await loadVisible(req);
  const { url, payment } = await startDepositCheckout(req.user, booking);
  res.status(201).json({ success: true, data: { url, tranId: payment.tranId, amountBdt: payment.amountBdt } });
}

// POST /api/bookings/:id/review (host) { rating, comment? }: once per completed booking.
async function createReview(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["rating", "comment"]);
  const rating = readNumber(body, "rating", { required: true, min: BookingReview.MIN_RATING, max: BookingReview.MAX_RATING, integer: true });
  const comment = readString(body, "comment", { min: 0, max: BookingReview.MAX_COMMENT }) || "";
  const booking = await loadVisible(req);
  if (booking.status !== "completed") throw new ApiError(409, "BOOKING_NOT_COMPLETED", "Only a completed booking can be reviewed.");
  let review;
  try {
    review = await BookingReview.create({ booking: booking._id, provider: booking.provider, host: booking.host, rating, comment });
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, "ALREADY_REVIEWED", "This booking already has a review.");
    throw error;
  }
  await review.populate("host", "name");
  res.status(201).json({ success: true, data: reviewView(review) });
}

// GET /api/bookings/:id/review (host, vendor, admin of this booking) -> the review, or null.
async function getReview(req, res) {
  const booking = await loadVisible(req);
  const review = await BookingReview.findOne({ booking: booking._id }).populate("host", "name");
  res.json({ success: true, data: review ? reviewView(review) : null });
}

module.exports = { createBooking, listBookings, getBooking, confirmBooking, declineBooking, cancelBooking, completeBooking, startDeposit, createReview, getReview };
