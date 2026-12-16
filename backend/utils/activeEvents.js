// How many events a host may have going at once (#70): Starter 1, Plus 3, Pro 5, Enterprise 10.
//
// An event is ACTIVE while it is a draft or published AND its date hasn't passed. Completed and
// cancelled events don't count, and neither does an event whose date has passed (it is over, even
// if the host hasn't marked it completed yet).
//
// Only adding an active event is limited: creating one, or moving a past event's date into the
// future. Existing events always stay readable and editable, also after a plan ends (#81).
const Event = require("../models/Event");
const { checkLimit, planLimitError } = require("./planCheck");

const ACTIVE_STATUSES = Object.freeze(["draft", "published"]);

function activeEventFilter(ownerId, now = new Date()) {
  return { owner: ownerId, status: { $in: ACTIVE_STATUSES }, eventDate: { $gte: now } };
}

function isActiveEvent(event, now = new Date()) {
  return ACTIVE_STATUSES.includes(event.status) && new Date(event.eventDate) >= now;
}

// { allowed, limit, used, plan } for adding one more active event. `except`: an event not to count
// (the one being rescheduled).
async function activeEventLimit(user, { except = null, now = new Date() } = {}) {
  const filter = activeEventFilter(user._id, now);
  if (except) filter._id = { $ne: except };
  const used = await Event.countDocuments(filter);
  return checkLimit(user, "activeEvents", used);
}

function refusal(check) {
  return planLimitError(check, check.limit === 1 ? "active event" : "active events", {
    hint: "Complete or cancel one, or upgrade your plan for more."
  });
}

// Throws 403 PLAN_LIMIT_REACHED if the user can't add another active event. Returns the check.
async function assertCanAddActiveEvent(user, options) {
  const check = await activeEventLimit(user, options);
  if (!check.allowed) throw refusal(check);
  return check;
}

// Call right after creating `event`. Two events created at the same moment can both pass the
// check above, so count again: if the user is now over the limit, this new event is removed and
// refused (like the AI request count in utils/gemini.js). The limit is never exceeded.
async function keepWithinActiveLimit(user, event, check) {
  if (check.limit === null) return; // no active-event cap until the shared plan check (#76) lands
  const active = await Event.countDocuments(activeEventFilter(user._id));
  if (active <= check.limit) return;
  await Event.deleteOne({ _id: event._id });
  throw refusal({ ...check, used: active - 1 });
}

module.exports = {
  ACTIVE_STATUSES,
  activeEventFilter,
  isActiveEvent,
  activeEventLimit,
  assertCanAddActiveEvent,
  keepWithinActiveLimit
};
