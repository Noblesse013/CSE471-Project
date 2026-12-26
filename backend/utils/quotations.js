// Quotation rules shared by the controller (#101): the transition check, the one conditional
// status update every action goes through, expiry, best-effort notifications and the JSON view.
//
//   const { changeStatus } = require("../utils/quotations");
//   await changeStatus(quotation, { to: "approved", action: "approved", user: req.user, version: 2 });
const Quotation = require("../models/Quotation");
const { ApiError } = require("./apiResponse");
const { notify } = require("./notify");
const { todayInDhaka } = require("./availability");

const { STATUS_TRANSITIONS, OPEN_STATUSES } = Quotation;

// True when the transition table allows `from` -> `to`.
function canTransition(from, to) {
  return Boolean(STATUS_TRANSITIONS[from]) && STATUS_TRANSITIONS[from].includes(to);
}

// Throws 409 INVALID_TRANSITION unless `from` -> `to` is allowed.
function assertTransition(from, to) {
  if (!canTransition(from, to)) {
    throw new ApiError(409, "INVALID_TRANSITION", `A ${from.replace("_", " ")} quotation can't become ${to.replace("_", " ")}.`);
  }
}

// One history entry for an action by `user` (or the system when user is null).
function historyEntry({ action, from, to, user, version = null, note = "" }) {
  return {
    action,
    from,
    to,
    actor: user ? user._id : null,
    actorRole: user ? user.role : "system",
    version,
    note: note || "",
    at: new Date()
  };
}

// Moves `quotation` to `to` in one conditional update: it only succeeds while the status (and the
// version) are still what was read, so simultaneous requests can't both win. Appends the history
// entry in the same update. `set` / `push` add more changes. Returns the updated document.
async function changeStatus(quotation, { to, action, user, note, version = null, set = {}, push = {} }) {
  const from = quotation.status;
  assertTransition(from, to);
  const updated = await Quotation.findOneAndUpdate(
    { _id: quotation._id, status: from, currentVersion: quotation.currentVersion },
    {
      $set: { ...set, status: to, open: OPEN_STATUSES.includes(to) },
      $push: { ...push, history: historyEntry({ action, from, to, user, version, note }) }
    },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ApiError(409, "QUOTATION_CHANGED", "This quotation was changed by someone else. Reload it and try again.");
  return updated;
}

// Marks every quoted quotation matching `filter` whose validity day has passed (Dhaka) as expired,
// with a system history entry. Called before quotations are read or approved.
async function expireStale(filter = {}) {
  const from = "quoted";
  await Quotation.updateMany(
    { ...filter, status: from, validUntil: { $lt: todayInDhaka() } },
    {
      $set: { status: "expired", open: false },
      $push: { history: historyEntry({ action: "expired", from, to: "expired", user: null, note: "The quote's valid-until date passed." }) }
    }
  );
}

// Sends a notification without ever failing the action that called it.
async function notifySafely(userId, message) {
  try {
    await notify(userId, message);
  } catch (error) {
    console.error("Quotation notification failed:", error.message);
  }
}

const idOf = (value) => (value && value._id ? value._id : value);

// A person shown in a view: { id, name } when populated, otherwise just the id.
function personView(value) {
  if (!value) return null;
  return value.name ? { id: String(value._id), name: value.name } : { id: String(value) };
}

// What the API returns for one quotation. `latest` is the newest version (null before the first quote).
function toView(quotation) {
  const q = quotation.toObject ? quotation.toObject() : quotation;
  const event = q.event && q.event.title ? { id: String(q.event._id), title: q.event.title, eventDate: q.event.eventDate } : { id: String(idOf(q.event)) };
  const provider = q.provider && q.provider.name
    ? { id: String(q.provider._id), name: q.provider.name, category: q.provider.category, slug: q.provider.slug || null }
    : { id: String(idOf(q.provider)) };
  return {
    id: String(q._id),
    host: personView(q.host),
    event,
    provider,
    category: q.category,
    package: q.package && q.package.id ? { ...q.package, id: String(q.package.id) } : null,
    date: q.date,
    shift: q.shift,
    guestCount: q.guestCount,
    notes: q.notes,
    status: q.status,
    currentVersion: q.currentVersion,
    validUntil: q.validUntil,
    revisionRequestNote: q.revisionRequestNote,
    latest: q.revisions.length ? q.revisions[q.revisions.length - 1] : null,
    revisions: q.revisions,
    approvedVersion: q.approvedVersion,
    approvedAt: q.approvedAt,
    history: q.history.map((h) => ({ ...h, actor: personView(h.actor) })),
    createdAt: q.createdAt,
    updatedAt: q.updatedAt
  };
}

// Cheapest first by the latest price; quotations without a price yet come last, oldest first.
function byPrice(a, b) {
  const pa = a.latest ? a.latest.price : Infinity;
  const pb = b.latest ? b.latest.price : Infinity;
  if (pa !== pb) return pa - pb;
  return new Date(a.createdAt) - new Date(b.createdAt);
}

module.exports = { canTransition, assertTransition, historyEntry, changeStatus, expireStale, notifySafely, toView, byPrice };
