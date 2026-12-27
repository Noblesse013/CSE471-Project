// Feature 1 - Event planning: events, invitations, RSVPs and the food plan.
const { randomBytes } = require("node:crypto");
const Event = require("../models/Event");
const Expense = require("../models/Expense");
const Contribution = require("../models/Contribution");
const { ApiError } = require("../utils/apiResponse");
const {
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
  readStringArray,
  readQueryEnum,
  findEvent,
  saveEvent,
  escapeRegex
} = require("../utils/eventHelpers");
const { DIETARY_LABELS, ALLERGY_TAGS, normalizeDietaryTag, normalizeDietaryTags } = require("../utils/dietaryTags");
const { notify } = require("../utils/notify");
const { uploadFile, IMAGE_TYPES } = require("../utils/upload");
const { activeEventLimit, assertCanAddActiveEvent, keepWithinActiveLimit, isActiveEvent } = require("../utils/activeEvents");

const {
  EVENT_TYPES, EVENT_THEMES, DIVISIONS, EVENT_STATUSES, LOCKED_STATUSES, STATUS_TRANSITIONS, MENU_CATEGORIES,
  FOOD_UNITS, CONTINUOUS_UNITS, DIETARY_TAGS, INVITATION_TEMPLATES, INVITATION_PALETTES, INVITATION_FONTS, RSVP_RESPONSES, MAX_PARTY_SIZE,
  MAX_CUSTOM_TAGS, MAX_GUEST_CUSTOM_NEEDS, MAX_CUSTOM_TAG_LENGTH, maxPortionPerGuest
} = Event;

const EVENT_FIELDS = [
  "title", "eventType", "eventDate", "division", "venue", "guestCount", "budget", "organizers", "menu",
  "dietaryRequirements", "dietaryTags", "customDietaryTags", "theme"
];
const REQUIRED_ON_CREATE = ["title", "eventType", "eventDate", "division", "venue", "guestCount", "budget", "organizers"];
const FIELD_HINTS = {
  owner: "The owner is always the logged-in user who creates the event.",
  status: "Change the status with PATCH /api/events/:id/status.",
  invitation: "Customize the invitation with PUT /api/events/:id/invitation.",
  rsvps: "Guests reply with POST /api/events/:id/rsvps.",
  foodPlan: "Update the food plan with PATCH /api/events/:id/food-plan."
};
const MENU_ITEM_FIELDS = ["name", "category", "portionPerGuest", "unit", "unitPrice", "dietaryTags"];
const PLACEHOLDERS = ["guest", "title", "date", "venue", "deadline"];
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- helpers ----------

function readDivision(body, required) {
  const value = body.division;
  if (value === undefined || value === null || value === "") {
    if (required) fail("division is required.");
    return undefined;
  }
  const match = typeof value === "string" && DIVISIONS.find((d) => d.toLowerCase() === value.trim().toLowerCase());
  if (!match) fail(`division must be one of Bangladesh's eight divisions: ${DIVISIONS.join(", ")}.`);
  return match;
}

// Diets from the shared list. "Halal", " HALAL " and "Gluten-free" all become their key, without repeats.
// Anything not on the list is a 400 that names it, so the caller can add it as a custom tag instead.
function readDietaryTags(body, field, { required = false } = {}) {
  const value = body[field];
  if (value === undefined || value === null) {
    if (required) fail(`${field} is required.`);
    return undefined;
  }
  if (!Array.isArray(value) || value.length > 20) fail(`${field} must be a list of up to 20 diets.`);
  const { tags, unknown } = normalizeDietaryTags(value);
  if (unknown.length) {
    const names = unknown.map((u) => JSON.stringify(u)).join(", ");
    fail(`${field} has ${names}, which ${unknown.length === 1 ? "isn't" : "aren't"} on the shared diet list (${DIETARY_TAGS.join(", ")}). Add other needs as custom tags.`);
  }
  return tags;
}

// Custom needs such as "No  shellfish" -> "no shellfish": trimmed, single spaces, lower case, no repeats.
// A value that IS on the shared list (e.g. "Vegan") is refused, so standard and custom never mix.
function readCustomTags(body, field, { max, required = false }) {
  const value = body[field];
  if (value === undefined || value === null) {
    if (required) fail(`${field} is required.`);
    return undefined;
  }
  if (!Array.isArray(value) || value.length > max) fail(`${field} must be a list of up to ${max} items.`);
  const tags = [];
  for (const item of value) {
    if (typeof item !== "string") fail(`Every item in ${field} must be text.`);
    const tag = item.trim().replace(/\s+/g, " ").toLowerCase();
    if (tag.length < 2 || tag.length > MAX_CUSTOM_TAG_LENGTH) fail(`Every item in ${field} must be 2 to ${MAX_CUSTOM_TAG_LENGTH} characters.`);
    const standard = normalizeDietaryTag(tag);
    if (standard) fail(`"${item.trim()}" is on the shared diet list, so choose ${standard} instead of adding it to ${field}.`);
    if (!tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

function readMenu(value) {
  if (!Array.isArray(value) || value.length > 30) fail("menu must be a list of up to 30 items.");
  const menu = value.map((item, i) => withPrefix(`menu[${i}]`, () => {
    if (!isPlainObject(item)) fail("each menu item must be an object.");
    rejectUnknownFields(item, MENU_ITEM_FIELDS);
    const name = readString(item, "name", { required: true, min: 2, max: 80 });
    const category = readEnum(item, "category", MENU_CATEGORIES) || "main";
    // The unit is read first because the portion limit depends on it (10 kg = 10,000 g).
    const unit = readEnum(item, "unit", FOOD_UNITS, { required: true });
    return {
      name,
      category,
      portionPerGuest: readNumber(item, "portionPerGuest", { required: true, positive: true, min: 0, max: maxPortionPerGuest(unit) }),
      unit,
      unitPrice: readMoney(item, "unitPrice", { required: false, allowZero: true }) ?? 0,
      dietaryTags: readDietaryTags(item, "dietaryTags") || []
    };
  }));
  if (new Set(menu.map((m) => m.name.toLowerCase())).size !== menu.length) fail("menu item names must be unique.");
  return menu;
}

// The look of the event's pages: one of EVENT_THEMES, or null (or "") to go back to the one
// that suits the event type. Not sent: undefined, so an edit leaves it as it is.
function readTheme(body) {
  if (!Object.hasOwn(body, "theme")) return undefined;
  const value = body.theme;
  if (value === null || value === "") return null;
  if (!EVENT_THEMES.includes(value)) fail(`theme must be one of: ${EVENT_THEMES.join(", ")} (or null for the default).`);
  return value;
}

// Validates a create (partial = false) or update (partial = true) body and returns only the fields sent.
function parseEventFields(body, { partial }) {
  requireObjectBody(body);
  rejectUnknownFields(body, EVENT_FIELDS, FIELD_HINTS);
  const need = (field) => (partial ? Object.hasOwn(body, field) : REQUIRED_ON_CREATE.includes(field));
  const fields = {
    title: readString(body, "title", { required: need("title"), min: 3, max: 120 }),
    eventType: readEnum(body, "eventType", EVENT_TYPES, { required: need("eventType") }),
    eventDate: readDate(body, "eventDate", { required: need("eventDate"), future: true }),
    division: readDivision(body, need("division")),
    venue: readString(body, "venue", { required: need("venue"), min: 3, max: 200 }),
    guestCount: readNumber(body, "guestCount", { required: need("guestCount"), integer: true, min: 1, max: 5000 }),
    budget: readMoney(body, "budget", { required: need("budget"), allowZero: true }),
    organizers: readStringArray(body, "organizers", { required: need("organizers"), minItems: 1, maxItems: 10, maxLength: 80 }),
    menu: Object.hasOwn(body, "menu") ? readMenu(body.menu) : undefined,
    dietaryRequirements: readStringArray(body, "dietaryRequirements", { required: need("dietaryRequirements"), maxItems: 20 }),
    dietaryTags: readDietaryTags(body, "dietaryTags", { required: need("dietaryTags") }),
    customDietaryTags: readCustomTags(body, "customDietaryTags", { max: MAX_CUSTOM_TAGS, required: need("customDietaryTags") }),
    theme: readTheme(body)
  };
  return Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined));
}

// The invitation's template, message, colours and font, checked the same way for the editor and
// for AI suggestions (#69, #73, #74). With required: false, a field that isn't sent stays undefined.
// palette and font are always optional: not sent (or null) means the template's own (#74).
function readInvitationText(body, { required }) {
  const template = readEnum(body, "template", INVITATION_TEMPLATES, { required });
  const palette = readEnum(body, "palette", INVITATION_PALETTES);
  const font = readEnum(body, "font", INVITATION_FONTS);
  const message = readString(body, "message", { required, min: 10, max: 1000 });
  const unknown = message && [...message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).find((p) => !PLACEHOLDERS.includes(p));
  if (unknown) fail(`Unknown placeholder {${unknown}}. You can use: ${PLACEHOLDERS.map((p) => `{${p}}`).join(", ")}.`);
  return { template, message, palette, font };
}

function assertEditable(event) {
  if (LOCKED_STATUSES.includes(event.status)) {
    throw new ApiError(409, "EVENT_LOCKED", `This event is ${event.status} and can no longer be changed.`);
  }
}

// kg and litre are planned in tenths; plates, pieces etc. in whole numbers. Always rounded up.
function quantityFor(item, headcount) {
  const raw = Number((item.portionPerGuest * headcount).toFixed(6));
  return CONTINUOUS_UNITS.includes(item.unit) ? Math.ceil(raw * 10) / 10 : Math.ceil(raw);
}

function rsvpStatusOf(event, now) {
  if (event.invitation && event.invitation.rsvpDeadline <= now) return "closed";
  if (event.status === "published" && event.invitation) return "open";
  return "not_open";
}

// Head counts are in people: each reply covers partySize people.
function rsvpSummary(event, now = new Date()) {
  const people = { yes: 0, maybe: 0, no: 0 };
  for (const r of event.rsvps) people[r.response] += r.partySize;
  return {
    expectedGuests: event.guestCount,
    replies: event.rsvps.length,
    attending: people.yes,
    maybe: people.maybe,
    declined: people.no,
    awaitingReply: Math.max(0, event.guestCount - people.yes - people.maybe - people.no),
    rsvpStatus: rsvpStatusOf(event, now)
  };
}

// While RSVPs are open, guests who have not replied yet are still planned for.
// After the deadline only "yes" and "maybe" replies count.
function buildFoodPlan(event, now = new Date()) {
  const rsvp = rsvpSummary(event, now);
  const countAwaiting = rsvp.rsvpStatus !== "closed";
  const headcount = rsvp.attending + rsvp.maybe + (countAwaiting ? rsvp.awaitingReply : 0);

  const items = event.menu.map((item) => {
    const recommendedQuantity = quantityFor(item, headcount);
    const unitPrice = Number(item.unitPrice || 0);
    const estimatedCost = Math.round(recommendedQuantity * unitPrice * 100) / 100;
    const plannedCost = Math.round(item.plannedQuantity * unitPrice * 100) / 100;
    return {
      menuItemId: item._id,
      name: item.name,
      unit: item.unit,
      portionPerGuest: item.portionPerGuest,
      unitPrice,
      plannedQuantity: item.plannedQuantity,
      recommendedQuantity,
      plannedCost,
      estimatedCost,
      change: Math.round((recommendedQuantity - item.plannedQuantity) * 10) / 10
    };
  });
  const totalEstimatedCost = Math.round(items.reduce((sum, item) => sum + item.estimatedCost, 0) * 100) / 100;
  const totalPlannedCost = Math.round(items.reduce((sum, item) => sum + item.plannedCost, 0) * 100) / 100;
  const overBudget = event.budget > 0 && totalEstimatedCost > event.budget;
  const overBy = overBudget ? Math.round((totalEstimatedCost - event.budget) * 100) / 100 : 0;

  const needs = {};
  for (const r of event.rsvps) {
    if (r.response === "no") continue;
    for (const need of r.dietaryNeeds) needs[need] = (needs[need] || 0) + r.partySize;
  }
  const dietaryNeeds = Object.entries(needs).map(([need, guests]) => ({
    need,
    guests,
    servedBy: event.menu.filter((m) => m.dietaryTags.includes(need)).map((m) => m.name)
  }));

  return {
    eventId: event._id,
    eventStatus: event.status,
    headcount,
    totalEstimatedCost,
    totalPlannedCost,
    overBudget,
    overBy,
    headcountRule: countAwaiting
      ? "attending + maybe + awaiting reply (RSVPs are not closed yet)"
      : "attending + maybe (the RSVP deadline has passed)",
    lastPlannedFor: event.foodPlan.headcount,
    needsUpdate: items.some((i) => i.change !== 0),
    rsvp,
    items,
    dietaryNeeds,
    unmetDietaryNeeds: dietaryNeeds.filter((d) => d.servedBy.length === 0).map((d) => d.need)
  };
}

// Who needs which diet, counted in people (partySize) from the RSVPs. "yes" and "maybe" are kept apart
// and "no" replies don't count. A guest who replies again replaces their old reply, so nobody is counted twice.
// Lists every diet the host chose or a guest needs, in the shared list's order, with the dishes that suit it.
function dietarySummary(event) {
  const people = { shared: new Map(), custom: new Map() };
  const add = (map, key, r) => {
    const count = map.get(key) || { attending: 0, maybe: 0 };
    count[r.response === "yes" ? "attending" : "maybe"] += r.partySize;
    map.set(key, count);
  };
  for (const r of event.rsvps) {
    if (r.response === "no") continue;
    for (const tag of r.dietaryNeeds) add(people.shared, tag, r);
    for (const need of r.customDietaryNeeds || []) add(people.custom, need, r);
  }

  const hostTags = event.dietaryTags || [];
  const hostCustom = event.customDietaryTags || [];
  const none = { attending: 0, maybe: 0 };
  const tags = DIETARY_TAGS.filter((tag) => hostTags.includes(tag) || people.shared.has(tag)).map((tag) => {
    const servedBy = event.menu.filter((m) => m.dietaryTags.includes(tag)).map((m) => m.name);
    return {
      tag,
      label: DIETARY_LABELS[tag],
      allergy: ALLERGY_TAGS.includes(tag),
      requiredByHost: hostTags.includes(tag),
      ...(people.shared.get(tag) || none),
      servedBy,
      covered: servedBy.length > 0
    };
  });
  const custom = [...new Set([...hostCustom, ...people.custom.keys()])].map((need) => ({
    need,
    requiredByHost: hostCustom.includes(need),
    ...(people.custom.get(need) || none)
  }));

  return {
    tags,
    custom,
    // Diets someone needs that no dish is tagged with. Custom needs can't be checked: dishes only carry shared tags.
    uncovered: tags.filter((t) => !t.covered).map((t) => t.tag)
  };
}

function withSummary(event) {
  return { ...event.toObject(), rsvpSummary: rsvpSummary(event), dietarySummary: dietarySummary(event) };
}

function formatDhaka(date) {
  return new Date(date).toLocaleString("en-GB", { timeZone: "Asia/Dhaka", dateStyle: "full", timeStyle: "short" });
}

function renderInvitation(event, guestName) {
  const values = {
    guest: guestName,
    title: event.title,
    date: formatDhaka(event.eventDate),
    venue: event.venue,
    deadline: formatDhaka(event.invitation.rsvpDeadline)
  };
  return event.invitation.message.replace(/\{(\w+)\}/g, (_, key) => values[key]);
}

function readContact(body) {
  const raw = readString(body, "contact", { required: true, min: 5, max: 120 });
  if (EMAIL.test(raw)) return raw.toLowerCase();
  const phone = raw.replace(/[\s-]/g, "");
  if (/^\+?\d{7,15}$/.test(phone)) {
    const digits = phone.replace(/^\+/, "");
    if (/^01\d{9}$/.test(digits)) return `+880${digits.slice(1)}`;
    if (/^8801\d{9}$/.test(digits)) return `+${digits}`;
    return phone.startsWith("+") ? phone : `+${digits}`;
  }
  return fail("contact must be an email address or a phone number.");
}

// ---------- API 1 - POST /api/events ----------
async function createEvent(req, res) {
  const fields = parseEventFields(req.body, { partial: false });
  // A new event is active (a draft with a future date), so the plan's active event limit applies (#70).
  const limit = await assertCanAddActiveEvent(req.user);
  const now = new Date();
  const menu = (fields.menu || []).map((item) => ({ ...item, plannedQuantity: quantityFor(item, fields.guestCount) }));

  const event = await Event.create({
    ...fields,
    owner: req.user._id,
    menu,
    status: "draft",
    foodPlan: { headcount: fields.guestCount, updatedAt: now },
    history: [{ type: "created", note: "Event created as a draft.", at: now }]
  });
  await keepWithinActiveLimit(req.user, event, limit);
  res.status(201).json({ success: true, message: "Event created as a draft.", data: withSummary(event) });
}

// ---------- GET /api/events/active-limit ----------
// "2 of 3 active events" on the host dashboard (#70): { used, limit, plan, canCreate }.
async function getActiveEventLimit(req, res) {
  const check = await activeEventLimit(req.user);
  res.json({ success: true, data: { used: check.used, limit: check.limit, plan: check.plan, canCreate: check.allowed } });
}

// ---------- API 2 - GET /api/events?when=upcoming&status=published&division=Dhaka&q=wedding ----------
// The logged-in user's own events (the dashboard list). when=upcoming: from now on, soonest first.
// when=past: already happened, most recent first. upcoming=true is the older name for when=upcoming.
async function listEvents(req, res) {
  const status = readQueryEnum(req.query, "status", EVENT_STATUSES);
  const eventType = readQueryEnum(req.query, "eventType", EVENT_TYPES);
  const division = readQueryEnum(req.query, "division", DIVISIONS);
  const upcoming = readQueryEnum(req.query, "upcoming", ["true", "false"]);
  const when = readQueryEnum(req.query, "when", ["upcoming", "past"]) || (upcoming === "true" ? "upcoming" : undefined);
  if (upcoming !== undefined && req.query.when !== undefined) fail("Use either when or upcoming, not both.");
  const { q } = req.query;
  if (q !== undefined && (typeof q !== "string" || q.trim().length < 2 || q.length > 100)) {
    fail("q must be 2 to 100 characters.");
  }

  const now = new Date();
  const filter = { owner: req.user._id };
  if (status) filter.status = status;
  if (eventType) filter.eventType = eventType;
  if (division) filter.division = division;
  if (when === "upcoming") filter.eventDate = { $gte: now };
  if (when === "past") filter.eventDate = { $lt: now };
  if (q) filter.title = { $regex: escapeRegex(q.trim()), $options: "i" };

  const events = await Event.find(filter).sort({ eventDate: when === "past" ? -1 : 1 });
  const data = events.map((event) => {
    const { rsvps, history, ...rest } = event.toObject();
    return { ...rest, rsvpSummary: rsvpSummary(event) };
  });
  res.json({ success: true, count: data.length, data });
}

// ---------- API 3 - GET /api/events/:id ----------
async function getEvent(req, res) {
  // Only the owner reaches this route, so the share link is included: the host must be able to
  // see it again later without making a new one (which would break links already sent to guests).
  const event = await Event.findById(req.params.id).select("+inviteToken");
  if (!event) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  const { inviteToken, ...data } = withSummary(event);
  res.json({ success: true, data: { ...data, sharePath: inviteToken ? `/invite/${inviteToken}` : null } });
}

// ---------- API 4 - PATCH /api/events/:id   (edit details, reschedule, change guests/budget/menu) ----------
async function updateEvent(req, res) {
  const { event, changes, foodPlanNeedsUpdate } = await editEvent(req.params.id, req.body, { user: req.user });
  if (changes.length === 0) {
    return res.json({ success: true, message: "Nothing changed.", data: withSummary(event) });
  }
  res.json({
    success: true,
    message: `Event updated: ${changes.map((c) => c.field).join(", ")}.`,
    foodPlanNeedsUpdate,
    data: withSummary(event)
  });
}

// Every edit of an event's details goes through here: the edit form (PATCH /api/events/:id) and
// applying an AI suggestion (#69), so both follow exactly the same rules.
// Returns { event, changes, foodPlanNeedsUpdate }; changes is empty if nothing changed (not saved).
// `note` is added to the event's history entry (e.g. "Applied an AI suggestion").
// `user`: who is editing, for the plan's active event limit (#70); the event's owner if not given.
// `planFor`: plan a changed menu for this headcount instead of the current plan's (an AI food plan
// made for the attendance now, #72). The food plan then counts as updated for that headcount.
async function editEvent(eventId, body, { note, user, planFor } = {}) {
  // Optional "version": the event's __v when the edit form was opened. If the event was saved
  // since (another tab, another device), answer 409 instead of silently overwriting that change.
  const { version, ...rest } = requireObjectBody(body);
  const expectedVersion = readNumber({ version }, "version", { integer: true, min: 0 });
  const fields = parseEventFields(rest, { partial: true });
  if (Object.keys(fields).length === 0) fail("Send at least one field to update.");

  const event = await findEvent(eventId);
  if (expectedVersion !== undefined && expectedVersion !== event.__v) {
    throw new ApiError(409, "EVENT_CHANGED", "This event was changed somewhere else. Reload it to see the latest version.");
  }
  assertEditable(event);

  const rsvp = rsvpSummary(event);
  if (fields.guestCount !== undefined && fields.guestCount < rsvp.attending + rsvp.maybe) {
    throw new ApiError(409, "GUEST_COUNT_TOO_LOW",
      `guestCount cannot be below the ${rsvp.attending + rsvp.maybe} guests who already replied yes or maybe.`);
  }
  if (fields.eventDate && event.invitation && fields.eventDate <= event.invitation.rsvpDeadline) {
    throw new ApiError(409, "DEADLINE_AFTER_EVENT",
      "The new eventDate is not after the RSVP deadline. Move the deadline with PUT /api/events/:id/invitation first.");
  }
  // Moving a past event's date into the future makes it active again: that's one more active event (#70).
  if (fields.eventDate && !isActiveEvent(event) && isActiveEvent({ status: event.status, eventDate: fields.eventDate })) {
    await assertCanAddActiveEvent(user || { _id: event.owner }, { except: event._id });
  }
  if (fields.organizers) {
    const kept = fields.organizers.map((o) => o.toLowerCase());
    const removed = event.organizers.filter((o) => !kept.includes(o.toLowerCase()));
    const used = removed.length && await Expense.exists({
      event: event._id,
      $or: [{ paidBy: { $in: removed } }, { "shares.member": { $in: removed } }]
    });
    if (used) {
      throw new ApiError(409, "ORGANIZER_HAS_EXPENSES", `Cannot remove ${removed.join(", ")}: they already have shared expenses.`);
    }
  }

  const before = event.toObject();
  const changes = [];
  for (const [field, value] of Object.entries(fields)) {
    if (field === "menu") {
      const same = JSON.stringify(before.menu.map(({ name, category, portionPerGuest, unit, unitPrice, dietaryTags }) =>
        ({ name, category, portionPerGuest, unit, unitPrice: unitPrice || 0, dietaryTags }))) === JSON.stringify(value);
      // An AI food plan is often the same portions for a new headcount (#72): that still changes
      // foodPlan.headcount and the planned quantities, so the menu isn't a no-op.
      const newHeadcount = planFor !== undefined && planFor !== event.foodPlan.headcount;
      if (same && !newHeadcount) continue;
      // New menu is planned for the same headcount as the current plan, or the one asked for.
      const headcount = planFor ?? event.foodPlan.headcount ?? event.guestCount;
      event.menu = value.map((item) => ({ ...item, plannedQuantity: quantityFor(item, headcount) }));
      if (planFor !== undefined) event.foodPlan = { headcount: planFor, updatedAt: new Date() };
      changes.push({ field: "menu", from: `${before.menu.length} items`, to: `${value.length} items` });
      continue;
    }
    if (JSON.stringify(before[field]) === JSON.stringify(value)) continue;
    changes.push({ field, from: before[field], to: value });
    event[field] = value;
  }

  if (changes.length === 0) return { event, changes, foodPlanNeedsUpdate: false };
  // With no dishes before this edit there was no food plan to keep, so the
  // plan follows the current headcount instead of the one set at creation.
  if (before.menu.length === 0 && planFor === undefined) {
    const headcount = buildFoodPlan(event).headcount;
    event.menu.forEach((item) => { item.plannedQuantity = quantityFor(item, headcount); });
    event.foodPlan = { headcount, updatedAt: new Date() };
  }
  event.history.push({ type: "updated", changes, ...(note ? { note } : {}) });
  const saved = await saveEvent(event);
  return { event: saved, changes, foodPlanNeedsUpdate: buildFoodPlan(saved).needsUpdate };
}

// ---------- DELETE /api/events/:id   body (optional): { reason } ----------
// A draft nobody has replied to is really deleted, with its expenses and contributions.
// A published event, or one with RSVPs, is cancelled instead so the guests' replies are kept.
// Completed and cancelled events stay as they are (later reports need them).
async function deleteEvent(req, res) {
  const body = req.body === undefined ? {} : requireObjectBody(req.body);
  rejectUnknownFields(body, ["reason"]);
  const reason = readString(body, "reason", { max: 300 }) || "Deleted by the host.";

  const event = await findEvent(req.params.id);
  if (LOCKED_STATUSES.includes(event.status)) {
    throw new ApiError(409, "EVENT_LOCKED", `This event is ${event.status} and can't be deleted.`);
  }

  if (event.status === "draft" && event.rsvps.length === 0) {
    // Only if it is still an unanswered draft, so a publish or RSVP arriving at the same moment isn't lost.
    const { deletedCount } = await Event.deleteOne({ _id: event._id, status: "draft", "rsvps.0": { $exists: false } });
    if (deletedCount === 0) throw new ApiError(409, "EVENT_CHANGED", "The event was changed by another request. Reload it and try again.");
    const [expenses, contributions] = await Promise.all([
      Expense.deleteMany({ event: event._id }),
      Contribution.deleteMany({ event: event._id })
    ]);
    return res.json({
      success: true,
      message: `Event "${event.title}" deleted.`,
      data: { _id: event._id, deleted: true, deletedExpenses: expenses.deletedCount, deletedContributions: contributions.deletedCount }
    });
  }

  const now = new Date();
  const cancelled = await Event.findOneAndUpdate(
    { _id: event._id, status: event.status },
    {
      $set: { status: "cancelled", cancellationReason: reason },
      $push: { history: { type: "status_changed", changes: [{ field: "status", from: event.status, to: "cancelled" }], note: reason, at: now } },
      $inc: { __v: 1 }
    },
    { new: true, runValidators: true }
  );
  if (!cancelled) throw new ApiError(409, "STATUS_CHANGED", "Status was changed by another request. Try again.");
  res.json({
    success: true,
    message: `Event "${event.title}" was cancelled instead of deleted, so the guests' replies are kept.`,
    data: { ...withSummary(cancelled), deleted: false }
  });
}

// ---------- API 5 - PUT /api/events/:id/invitation   body: { template, message, rsvpDeadline, coverImage?, palette?, font? } ----------
async function updateInvitation(req, res) {
  const saved = await saveInvitation(req.params.id, req.body);
  res.json({
    success: true,
    message: "Invitation saved.",
    data: {
      invitation: saved.invitation,
      inviteToken: saved.inviteToken,
      sharePath: `/invite/${saved.inviteToken}`,
      preview: renderInvitation(saved, "Guest")
    }
  });
}

// Every invitation save goes through here: the invitation editor (PUT /api/events/:id/invitation)
// and applying an AI suggestion (#69). Returns the saved event, with its inviteToken.
// `version` (optional): the event's __v the change was based on; 409 EVENT_CHANGED if it moved on.
async function saveInvitation(eventId, rawBody, { note, version } = {}) {
  const body = requireObjectBody(rawBody);
  rejectUnknownFields(body, ["template", "message", "rsvpDeadline", "coverImage", "palette", "font"]);
  const { template, message, palette = null, font = null } = readInvitationText(body, { required: true });
  const rsvpDeadline = readDate(body, "rsvpDeadline", { required: true, future: true });
  const coverImage = readString(body, "coverImage", { max: 2048 }) || null;

  // inviteToken is hidden by default (select: false). Load it, or every save would issue a new
  // link and the one guests already have would stop working.
  const event = await Event.findById(eventId).select("+inviteToken");
  if (!event) throw new ApiError(404, "EVENT_NOT_FOUND", "Event not found.");
  if (version !== undefined && version !== event.__v) {
    throw new ApiError(409, "EVENT_CHANGED", "This event was changed somewhere else. Reload it to see the latest version.");
  }
  assertEditable(event);
  if (rsvpDeadline >= event.eventDate) fail("rsvpDeadline must be before the event date.");

  const previous = event.invitation;
  if (!event.inviteToken) event.inviteToken = randomBytes(16).toString("base64url");
  event.invitation = { template, palette, font, message, rsvpDeadline, coverImage, updatedAt: new Date() };
  const was = (field) => (previous ? previous[field] ?? null : null);
  event.history.push({
    type: "invitation_updated",
    changes: [
      { field: "template", from: was("template"), to: template },
      // The colours and font only when they changed, so older histories read the same.
      ...["palette", "font"].filter((f) => was(f) !== (f === "palette" ? palette : font))
        .map((f) => ({ field: f, from: was(f), to: f === "palette" ? palette : font })),
      { field: "rsvpDeadline", from: was("rsvpDeadline"), to: rsvpDeadline }
    ],
    ...(note ? { note } : {})
  });
  return saveEvent(event);
}

// ---------- POST /api/events/:id/invitation/cover   multipart/form-data, field "cover" ----------
// Stores the picture with the shared upload helper (#16) and returns its link. The host then
// saves it as coverImage with PUT /api/events/:id/invitation, like a pasted link.
async function uploadInvitationCover(req, res) {
  const event = await findEvent(req.params.id);
  assertEditable(event);
  const { url } = await uploadFile(req.file, { folder: `utshob/invitations/${event._id}`, allowedTypes: IMAGE_TYPES });
  res.status(201).json({ success: true, message: "Cover picture uploaded. Save the invitation to use it.", data: { url } });
}

// ---------- API 6 - PATCH /api/events/:id/status   body: { status, reason } ----------
async function updateEventStatus(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["status", "reason"]);
  const status = readEnum(body, "status", EVENT_STATUSES, { required: true });
  const reason = readString(body, "reason", { max: 300 });
  if (status === "cancelled" && !reason) fail("reason is required to cancel an event.");

  const event = await findEvent(req.params.id);
  if (!STATUS_TRANSITIONS[event.status].includes(status)) {
    throw new ApiError(409, "INVALID_TRANSITION", `Cannot change status from ${event.status} to ${status}.`);
  }
  const now = new Date();
  if (status === "published") {
    if (!event.invitation) {
      throw new ApiError(409, "INVITATION_MISSING", "Customize the invitation (PUT /api/events/:id/invitation) before publishing.");
    }
    if (event.eventDate <= now) throw new ApiError(409, "EVENT_DATE_PASSED", "The event date has passed. Reschedule it before publishing.");
    if (event.invitation.rsvpDeadline <= now) {
      throw new ApiError(409, "RSVP_DEADLINE_PASSED", "The RSVP deadline has passed. Set a new one before publishing.");
    }
  }
  if (status === "completed" && event.eventDate > now) {
    throw new ApiError(409, "EVENT_NOT_HELD_YET", "An event can only be completed after its date.");
  }

  const set = { status };
  if (status === "cancelled") set.cancellationReason = reason;
  // Update only if the status is still the one we checked, so two requests can't both change it.
  const updated = await Event.findOneAndUpdate(
    { _id: event._id, status: event.status },
    {
      $set: set,
      $push: { history: { type: "status_changed", changes: [{ field: "status", from: event.status, to: status }], note: reason, at: now } },
      $inc: { __v: 1 }
    },
    { new: true, runValidators: true }
  );
  if (!updated) throw new ApiError(409, "STATUS_CHANGED", "Status was changed by another request. Try again.");
  res.json({ success: true, message: `Event ${status}.`, data: withSummary(updated) });
}

// ---------- API 7 - POST /api/events/:id/rsvps ----------
// body: { guestName, contact, response, partySize, dietaryNeeds, customDietaryNeeds }
async function submitRsvp(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["guestName", "contact", "response", "partySize", "dietaryNeeds", "customDietaryNeeds"]);
  const guestName = readString(body, "guestName", { required: true, min: 2, max: 80 });
  const contact = readContact(body);
  const response = readEnum(body, "response", RSVP_RESPONSES, { required: true });
  const partySize = readNumber(body, "partySize", { integer: true, min: 1, max: MAX_PARTY_SIZE }) ?? 1;
  const dietaryNeeds = readDietaryTags(body, "dietaryNeeds") || [];
  const customDietaryNeeds = readCustomTags(body, "customDietaryNeeds", { max: MAX_GUEST_CUSTOM_NEEDS }) || [];

  const event = await findEvent(req.params.id);
  const now = new Date();
  if (event.status !== "published") {
    throw new ApiError(409, "EVENT_NOT_OPEN", `RSVPs are only accepted for published events. This event is ${event.status}.`);
  }
  if (event.invitation.rsvpDeadline <= now) throw new ApiError(409, "RSVP_CLOSED", "The RSVP deadline has passed.");

  // Answering again with the same contact updates the earlier reply instead of adding a second one.
  const existing = event.rsvps.find((r) => r.contact === contact);
  const others = rsvpSummary({ ...event.toObject(), rsvps: event.rsvps.filter((r) => r !== existing) }, now);
  if (response !== "no" && others.attending + others.maybe + partySize > event.guestCount) {
    throw new ApiError(409, "GUEST_LIMIT_REACHED",
      `Only ${event.guestCount - others.attending - others.maybe} more guests fit the planned guest count of ${event.guestCount}.`);
  }

  const reply = { guestName, response, partySize, dietaryNeeds, customDietaryNeeds, updatedAt: now };
  // __v must still match what we read, so two replies saved at the same moment can't both pass the checks above.
  const updated = existing
    ? await Event.findOneAndUpdate(
      { _id: event._id, __v: event.__v, "rsvps.contact": contact },
      { $set: Object.fromEntries(Object.entries(reply).map(([k, v]) => [`rsvps.$.${k}`, v])), $inc: { __v: 1 } },
      { new: true, runValidators: true }
    )
    : await Event.findOneAndUpdate(
      { _id: event._id, __v: event.__v },
      { $push: { rsvps: { ...reply, contact, respondedAt: now } }, $inc: { __v: 1 } },
      { new: true, runValidators: true }
    );
  if (!updated) throw new ApiError(409, "RSVP_CONFLICT", "The event changed while this RSVP was being saved. Try again.");

  const plan = buildFoodPlan(updated, now);
  // Tell the host once, when this reply is the one that makes the food plan out of date (#14).
  // Later replies don't repeat it until the host updates the plan again.
  if (plan.needsUpdate && !buildFoodPlan(event, now).needsUpdate && updated.owner) {
    try {
      await notify(updated.owner, `Guest replies changed the numbers for "${updated.title}". ` +
        `Food is now needed for ${plan.headcount} people (planned for ${plan.lastPlannedFor}). Review the food plan.`);
    } catch (error) {
      // The reply is already saved; a missed alert must not fail the guest's RSVP.
      console.error("Food plan notification failed:", error && error.message);
    }
  }
  res.status(existing ? 200 : 201).json({
    success: true,
    message: existing ? "RSVP updated." : "RSVP recorded.",
    data: {
      rsvp: updated.rsvps.find((r) => r.contact === contact),
      attendance: plan.rsvp,
      foodPlanNeedsUpdate: plan.needsUpdate
    }
  });
}

// ---------- API 8 - GET /api/events/:id/food-plan ----------
async function getFoodPlan(req, res) {
  const event = await findEvent(req.params.id);
  res.json({ success: true, data: buildFoodPlan(event) });
}

// ---------- API 9 - PATCH /api/events/:id/food-plan   body: { note } ----------
async function applyFoodPlan(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["note"]);
  const note = readString(body, "note", { max: 300 });

  const event = await findEvent(req.params.id);
  assertEditable(event);
  if (event.menu.length === 0) throw new ApiError(409, "MENU_EMPTY", "Add menu items before planning food.");

  const plan = buildFoodPlan(event);
  if (!plan.needsUpdate && plan.headcount === event.foodPlan.headcount) {
    throw new ApiError(409, "FOOD_PLAN_UP_TO_DATE", `The food plan already matches ${plan.headcount} guests.`);
  }

  const changes = [{ field: "headcount", from: event.foodPlan.headcount, to: plan.headcount }];
  event.menu.forEach((item, i) => {
    const next = plan.items[i].recommendedQuantity;
    if (next !== item.plannedQuantity) changes.push({ field: `${item.name} (${item.unit})`, from: item.plannedQuantity, to: next });
    item.plannedQuantity = next;
  });
  event.foodPlan = { headcount: plan.headcount, updatedAt: new Date() };
  event.history.push({ type: "food_plan_updated", changes, note });
  const saved = await saveEvent(event);

  res.json({ success: true, message: `Food plan updated for ${plan.headcount} guests.`, changes, data: buildFoodPlan(saved) });
}

async function rejectFoodPlan(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["note"]);
  const note = readString(body, "note", { max: 300 });
  const event = await findEvent(req.params.id);
  assertEditable(event);
  const plan = buildFoodPlan(event);
  if (!plan.needsUpdate) throw new ApiError(409, "FOOD_PLAN_UP_TO_DATE", "There is no new food-plan suggestion to reject.");
  event.history.push({
    type: "food_plan_updated",
    changes: [{ field: "suggestion", from: plan.lastPlannedFor, to: plan.headcount }],
    note: note || "Host rejected the attendance-based food-plan suggestion."
  });
  const saved = await saveEvent(event);
  res.json({ success: true, message: "Food-plan suggestion rejected. The existing quantities were kept.", data: buildFoodPlan(saved) });
}

async function getPublicInvitation(req, res) {
  const event = await Event.findOne({ inviteToken: req.params.token });
  if (!event || !event.invitation) throw new ApiError(404, "INVITATION_NOT_FOUND", "This invitation link is invalid.");
  res.json({
    success: true,
    data: {
      title: event.title,
      eventType: event.eventType,
      eventDate: event.eventDate,
      venue: event.venue,
      division: event.division,
      message: renderInvitation(event, "Guest"),
      template: event.invitation.template,
      palette: event.invitation.palette || null,
      font: event.invitation.font || null,
      coverImage: event.invitation.coverImage,
      rsvpDeadline: event.invitation.rsvpDeadline,
      status: event.status
    }
  });
}

async function submitInvitationRsvp(req, res) {
  const event = await Event.findOne({ inviteToken: req.params.token }).select("_id");
  if (!event) throw new ApiError(404, "INVITATION_NOT_FOUND", "This invitation link is invalid.");
  req.params.id = event._id.toString();
  return submitRsvp(req, res);
}

async function regenerateInvitationLink(req, res) {
  const event = await findEvent(req.params.id);
  if (!event.invitation) throw new ApiError(409, "INVITATION_MISSING", "Save the invitation before creating a link.");
  event.inviteToken = randomBytes(16).toString("base64url");
  event.history.push({ type: "invitation_updated", changes: [{ field: "inviteToken", to: "regenerated" }], note: "Invitation link regenerated." });
  const saved = await saveEvent(event);
  res.json({ success: true, message: "Old invitation links no longer work.", data: { inviteToken: saved.inviteToken, sharePath: `/invite/${saved.inviteToken}` } });
}

async function getEventRsvps(req, res) {
  const event = await findEvent(req.params.id);
  res.json({ success: true, data: { summary: rsvpSummary(event), rsvps: event.rsvps } });
}

module.exports = {
  createEvent,
  getActiveEventLimit,
  listEvents,
  getEvent,
  updateEvent,
  deleteEvent,
  updateEventStatus,
  updateInvitation,
  uploadInvitationCover,
  submitRsvp,
  submitInvitationRsvp,
  getPublicInvitation,
  regenerateInvitationLink,
  getEventRsvps,
  getFoodPlan,
  applyFoodPlan,
  rejectFoodPlan,
  // used by AI suggestions (#69), so applying one follows the same rules as a manual edit
  editEvent,
  assertEditable,
  saveInvitation,
  parseEventFields,
  readInvitationText,
  withSummary,
  renderInvitation,
  // used by the tests and the seed
  quantityFor,
  buildFoodPlan
};
