// Booking rules shared by the controller and the availability callers (#101): the transition
// check, the one conditional status update every action goes through, booked slots for the
// availability check, best-effort notifications and the JSON view.
//
//   const { attachBookedSlots } = require("../utils/bookings");
//   await attachBookedSlots(provider, { date });             // then isAvailable(provider, date, shift)
//   await changeStatus(booking, { to: "cancelled", action: "cancelled", user: req.user, note: reason });
const Booking = require("../models/Booking");
const { ApiError } = require("./apiResponse");
const { notify } = require("./notify");

const { STATUS_TRANSITIONS, ACTIVE_STATUSES, holdsSlotFor } = Booking;

// The deposit is this share of the booked price (#101 phase C).
const DEPOSIT_PERCENT = 20;

// The deposit for a booked price, in whole taka.
const depositFor = (price) => Math.round((price * DEPOSIT_PERCENT) / 100);

// True when the transition table allows `from` -> `to`.
function canTransition(from, to) {
  return Boolean(STATUS_TRANSITIONS[from]) && STATUS_TRANSITIONS[from].includes(to);
}

// Throws 409 INVALID_TRANSITION unless `from` -> `to` is allowed.
function assertTransition(from, to) {
  if (!canTransition(from, to)) throw new ApiError(409, "INVALID_TRANSITION", `A ${from} booking can't become ${to}.`);
}

// One history entry for an action by `user`.
function historyEntry({ action, from, to, user, note = "" }) {
  return { action, from, to, actor: user ? user._id : null, actorRole: user ? user.role : "system", note: note || "", at: new Date() };
}

// Moves `booking` to `to` in one conditional update: it only succeeds while the status is still
// what was read, so simultaneous requests can't both win. Leaving pending/confirmed frees the slot.
// Appends the history entry in the same update. `set` adds more changes. Returns the updated booking.
async function changeStatus(booking, { to, action, user, note, set = {} }) {
  const from = booking.status;
  assertTransition(from, to);
  const stillActive = ACTIVE_STATUSES.includes(to);
  const updated = await Booking.findOneAndUpdate(
    { _id: booking._id, status: from },
    {
      $set: { ...set, status: to, active: stillActive, holdsSlot: stillActive && holdsSlotFor(booking.category) },
      $push: { history: historyEntry({ action, from, to, user, note }) }
    },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ApiError(409, "BOOKING_CHANGED", "This booking was changed by someone else. Reload it and try again.");
  return updated;
}

// Sets provider.bookedSlots ([{ date, shift }]) on each provider from its active bookings, so
// dayAvailability / isAvailable see them as busy. Only providers whose bookings hold a slot
// (venues, restaurants) get any. Pass { date } for one day or { from, to } for a range.
async function attachBookedSlots(providers, { date, from, to } = {}) {
  const list = (Array.isArray(providers) ? providers : [providers]).filter(Boolean);
  for (const provider of list) provider.bookedSlots = [];
  const holding = list.filter((p) => holdsSlotFor(p.category));
  if (!holding.length) return providers;
  const filter = { provider: { $in: holding.map((p) => p._id) }, holdsSlot: true };
  if (date) filter.date = date;
  else if (from && to) filter.date = { $gte: from, $lte: to };
  const rows = await Booking.find(filter).select("provider date shift").lean();
  const byProvider = new Map(holding.map((p) => [String(p._id), p]));
  for (const row of rows) {
    const provider = byProvider.get(String(row.provider));
    if (provider) provider.bookedSlots.push({ date: row.date, shift: row.shift });
  }
  return providers;
}

// Sends a notification without ever failing the action that called it.
async function notifySafely(userId, message) {
  try {
    await notify(userId, message);
  } catch (error) {
    console.error("Booking notification failed:", error.message);
  }
}

const idOf = (value) => (value && value._id ? value._id : value);

// A person shown in a view: { id, name } when populated, otherwise just the id.
function personView(value) {
  if (!value) return null;
  return value.name ? { id: String(value._id), name: value.name } : { id: String(value) };
}

// What the API returns for one booking.
function toView(booking) {
  const b = booking.toObject ? booking.toObject() : booking;
  const event = b.event && b.event.title ? { id: String(b.event._id), title: b.event.title, eventDate: b.event.eventDate } : { id: String(idOf(b.event)) };
  const provider = b.provider && b.provider.name
    ? { id: String(b.provider._id), name: b.provider.name, category: b.provider.category, slug: b.provider.slug || null }
    : { id: String(idOf(b.provider)) };
  return {
    id: String(b._id),
    reference: b.reference || null,
    host: personView(b.host),
    event,
    provider,
    quotation: b.quotation ? String(idOf(b.quotation)) : null,
    quotationVersion: b.quotationVersion,
    category: b.category,
    package: b.package && b.package.id ? { id: String(b.package.id), name: b.package.name } : null,
    date: b.date,
    shift: b.shift,
    guestCount: b.guestCount,
    price: b.price,
    notes: b.notes,
    status: b.status,
    confirmedAt: b.confirmedAt,
    completedAt: b.completedAt,
    deposit: b.deposit && b.deposit.tranId
      ? { amountBdt: b.deposit.amountBdt, paidAt: b.deposit.paidAt, balanceDue: Math.max(0, b.price - b.deposit.amountBdt) }
      : null,
    depositDue: b.deposit && b.deposit.tranId ? 0 : depositFor(b.price),
    cancellation: b.cancellation && b.cancellation.at ? { ...b.cancellation, by: personView(b.cancellation.by) } : null,
    history: b.history.map((h) => ({ ...h, actor: personView(h.actor) })),
    createdAt: b.createdAt,
    updatedAt: b.updatedAt
  };
}

module.exports = { DEPOSIT_PERCENT, depositFor, canTransition, assertTransition, historyEntry, changeStatus, attachBookedSlots, notifySafely, toView };
