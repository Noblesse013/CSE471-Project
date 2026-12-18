const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const Event = require("../models/Event");
const AiSuggestion = require("../models/AiSuggestion");
const eventRoutes = require("../routes/api/eventRoutes");
const aiRoutes = require("../routes/api/aiRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");
const { checkChanges, createSuggestion } = require("../utils/aiSuggestions");

// #69: AI only suggests; the host reviews, then applies or discards. Applying follows the same
// rules as a manual edit. No AI is called here: suggestions are made directly.

function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/events", eventRoutes);
  app.use("/api/ai", aiRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f100000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f100000000000000000002", name: "Other Host", role: "host", status: "active" };
const DONOR = { _id: "64f100000000000000000003", name: "Donor", role: "donor", status: "active" };
const DAY = 24 * 60 * 60 * 1000;
const inDays = (n) => new Date(Date.now() + n * DAY).toISOString();

let mongod;
let server;
let base;

async function api(method, path, body, user = HOST) {
  const headers = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(base + path, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
  return { status: res.status, body: await res.json().catch(() => undefined) };
}
const code = (res) => res.body && res.body.error && res.body.error.code;

const TEHARI = { name: "Beef tehari", category: "main", portionPerGuest: 0.3, unit: "kg", unitPrice: 600, dietaryTags: ["halal"] };
async function newEvent(overrides = {}) {
  const res = await api("POST", "/api/events", {
    title: "Graduation Dinner",
    eventType: "community",
    eventDate: inDays(21),
    division: "dhaka",
    venue: "Gulshan Club, Dhaka",
    guestCount: 50,
    budget: 100000,
    organizers: ["Tareq Sujat"],
    menu: [TEHARI],
    ...overrides
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return Event.findById(res.body.data._id).select("+inviteToken");
}

async function withInvitation(event) {
  const res = await api("PUT", `/api/events/${event._id}/invitation`, {
    template: "classic", message: "Join us for {title} at {venue}!", rsvpDeadline: inDays(10)
  });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return Event.findById(event._id).select("+inviteToken");
}

const suggest = (event, kind, changes, extra = {}) => createSuggestion({
  user: HOST, event, kind, input: { guestCount: event.guestCount }, output: { raw: true }, changes, note: "Saves money.", ...extra
});
const apply = (s, user) => api("POST", `/api/ai/suggestions/${s._id}/apply`, undefined, user);
const discard = (s, user) => api("POST", `/api/ai/suggestions/${s._id}/discard`, undefined, user);

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_ai_suggestions_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await Promise.all([Event.deleteMany({}), AiSuggestion.deleteMany({})]);
});

describe("checkChanges: the same rules as a manual edit", () => {
  test("accepts what the host could save by hand", () => {
    assert.equal(checkChanges("budget", { budget: 90000 }), null);
    assert.equal(checkChanges("budget", { budget: 90000, menu: [TEHARI] }), null);
    assert.equal(checkChanges("food_plan", { menu: [TEHARI] }), null);
    assert.equal(checkChanges("wording", { message: "Please join us for {title}!" }), null);
    assert.equal(checkChanges("template", { template: "floral" }), null);
  });

  test("rejects other fields, empty changes and values a manual edit would refuse", () => {
    assert.match(checkChanges("poem", { budget: 1 }), /unknown kind/);
    assert.match(checkChanges("budget", {}), /changes nothing/);
    assert.match(checkChanges("budget", null), /must be an object/);
    assert.match(checkChanges("budget", { venue: "Elsewhere" }), /can't change venue/);
    assert.match(checkChanges("food_plan", { budget: 5 }), /can't change budget/);
    assert.match(checkChanges("wording", { template: "floral" }), /can't change template/);
    assert.ok(checkChanges("budget", { budget: -1 }));
    assert.ok(checkChanges("budget", { budget: "lots" }));
    assert.ok(checkChanges("food_plan", { menu: [{ ...TEHARI, unit: "bucket" }] }));
    assert.ok(checkChanges("food_plan", { menu: [TEHARI, TEHARI] }), "duplicate dish names");
    assert.match(checkChanges("wording", { message: "Call {phone} to reply" }), /Unknown placeholder \{phone\}/);
    assert.ok(checkChanges("wording", { message: "Hi" }), "too short");
    assert.ok(checkChanges("template", { template: "neon" }));
  });

  test("createSuggestion refuses changes that fail the check", async () => {
    const event = await newEvent();
    await assert.rejects(suggest(event, "budget", { budget: -5 }), /createSuggestion/);
    assert.equal(await AiSuggestion.countDocuments(), 0);
  });

  test("a suggestion remembers the current values next to the suggested ones", async () => {
    const event = await newEvent();
    const s = await suggest(event, "budget", { budget: 90000 });
    assert.deepEqual(s.before, { budget: 100000 });
    assert.equal(s.eventVersion, event.__v);
    assert.equal(s.status, "pending");
  });
});

describe("applying", () => {
  test("a budget suggestion changes the event through the normal edit, once", async () => {
    const event = await newEvent();
    const s = await suggest(event, "budget", { budget: 90000 });
    const res = await apply(s);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.event.budget, 90000);
    assert.equal(res.body.data.suggestion.status, "applied");
    assert.equal(res.body.data.event.inviteToken, undefined);
    const saved = await Event.findById(event._id);
    assert.equal(saved.budget, 90000);
    const last = saved.history.at(-1);
    assert.equal(last.type, "updated");
    assert.equal(last.note, "Applied an AI suggestion.");

    assert.equal(code(await apply(s)), "SUGGESTION_APPLIED", "can't apply twice");
    assert.equal(code(await discard(s)), "SUGGESTION_APPLIED", "can't discard once applied");
  });

  test("a food plan suggestion replaces the menu and plans quantities like a manual edit", async () => {
    const event = await newEvent();
    const menu = [{ ...TEHARI, portionPerGuest: 0.25 }, { name: "Borhani", category: "drink", portionPerGuest: 0.2, unit: "litre", unitPrice: 150, dietaryTags: [] }];
    const s = await suggest(event, "food_plan", { menu });
    assert.equal(s.before.menu.length, 1);
    assert.equal(s.before.menu[0].name, "Beef tehari");
    assert.equal(s.before.menu[0].plannedQuantity, undefined, "the review shows dishes, not planned amounts");
    assert.equal((await apply(s)).status, 200);
    const saved = await Event.findById(event._id);
    assert.deepEqual(saved.menu.map((m) => [m.name, m.plannedQuantity]), [["Beef tehari", 12.5], ["Borhani", 10]]);
  });

  test("a suggestion that matches the event already is applied without saving anything", async () => {
    const event = await withInvitation(await newEvent());
    const sameBudget = await suggest(event, "budget", { budget: 100000 });
    const res = await apply(sameBudget);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.changed, false);
    assert.match(res.body.message, /already matched/);
    assert.equal(res.body.data.suggestion.status, "applied", "it can't be applied again");

    const fresh = await Event.findById(event._id);
    const sameTemplate = await suggest(fresh, "template", { template: "classic" });
    const again = await apply(sameTemplate);
    assert.equal(again.status, 200);
    assert.equal(again.body.data.changed, false);
    assert.equal(again.body.data.event.inviteToken, undefined);
    const saved = await Event.findById(event._id);
    assert.equal(saved.__v, event.__v, "nothing was saved");
    assert.equal(saved.history.length, event.history.length, "no empty history entry");

    const real = await apply(await suggest(saved, "budget", { budget: 90000 }));
    assert.equal(real.body.data.changed, true);
    assert.match(real.body.message, /was applied/);
  });

  test("if the event changed since, applying is refused and the suggestion stays pending", async () => {
    const event = await newEvent();
    const s = await suggest(event, "budget", { budget: 90000 });
    assert.equal((await api("PATCH", `/api/events/${event._id}`, { venue: "Dhanmondi Club, Dhaka" })).status, 200);
    const res = await apply(s);
    assert.equal(res.status, 409);
    assert.equal(code(res), "SUGGESTION_OUTDATED");
    assert.match(res.body.error.message, /Ask AI again/);
    assert.equal((await AiSuggestion.findById(s._id)).status, "pending");
    assert.equal((await Event.findById(event._id)).budget, 100000);
    assert.equal((await discard(s)).status, 200, "an outdated suggestion can still be discarded");
  });

  test("a value a manual edit would refuse is refused, and the suggestion stays pending", async () => {
    const event = await newEvent();
    // Made without the check, as if AI's answer had slipped through.
    const s = await AiSuggestion.create({
      user: HOST._id, event: event._id, kind: "budget", changes: { budget: -5 }, before: { budget: 100000 }, eventVersion: event.__v
    });
    const res = await apply(s);
    assert.equal(res.status, 400);
    assert.equal(code(res), "VALIDATION_ERROR");
    assert.equal((await AiSuggestion.findById(s._id)).status, "pending");
    assert.equal((await Event.findById(event._id)).budget, 100000);
  });

  test("a locked event can't be changed by a suggestion either", async () => {
    const event = await newEvent();
    const s = await suggest(event, "budget", { budget: 90000 });
    await Event.updateOne({ _id: event._id }, { $set: { status: "cancelled" } }); // doesn't move __v
    assert.equal(code(await apply(s)), "EVENT_LOCKED");
    assert.equal((await AiSuggestion.findById(s._id)).status, "pending");
  });

  test("two Apply clicks at once apply it only once", async () => {
    const event = await newEvent();
    const s = await suggest(event, "budget", { budget: 90000 });
    const results = await Promise.all([apply(s), apply(s), apply(s)]);
    assert.deepEqual(results.map((r) => r.status).sort(), [200, 409, 409]);
    const saved = await Event.findById(event._id);
    assert.equal(saved.history.filter((h) => h.note === "Applied an AI suggestion.").length, 1);
  });

  test("invitation wording: only the message changes, and the guests' link keeps working", async () => {
    const event = await withInvitation(await newEvent());
    const s = await suggest(event, "wording", { message: "Dear {guest}, please celebrate {title} with us!" });
    assert.deepEqual(s.before, { message: "Join us for {title} at {venue}!" });
    assert.equal((await apply(s)).status, 200);
    const saved = await Event.findById(event._id).select("+inviteToken");
    assert.equal(saved.invitation.message, "Dear {guest}, please celebrate {title} with us!");
    assert.equal(saved.invitation.template, "classic");
    assert.equal(saved.inviteToken, event.inviteToken, "the invitation link didn't change");
    assert.equal(saved.history.at(-1).type, "invitation_updated");
    assert.equal(saved.history.at(-1).note, "Applied an AI suggestion.");
  });

  test("invitation design: only the template changes", async () => {
    const event = await withInvitation(await newEvent());
    const s = await suggest(event, "template", { template: "floral" });
    assert.equal((await apply(s)).status, 200);
    const saved = await Event.findById(event._id);
    assert.equal(saved.invitation.template, "floral");
    assert.equal(saved.invitation.message, "Join us for {title} at {venue}!");
  });

  test("invitation suggestions need an invitation first", async () => {
    const event = await newEvent();
    const s = await suggest(event, "wording", { message: "Please join us for {title}!" });
    assert.equal(code(await apply(s)), "INVITATION_NOT_SET_UP");
    assert.equal((await AiSuggestion.findById(s._id)).status, "pending");
  });
});

describe("discarding", () => {
  test("changes nothing, and a discarded suggestion can't be applied", async () => {
    const event = await newEvent();
    const s = await suggest(event, "budget", { budget: 90000 });
    const res = await discard(s);
    assert.equal(res.status, 200);
    assert.equal(res.body.data.status, "discarded");
    assert.equal((await Event.findById(event._id)).budget, 100000);
    assert.equal(code(await apply(s)), "SUGGESTION_DISCARDED");
    assert.equal(code(await discard(s)), "SUGGESTION_DISCARDED");
  });
});

describe("reading suggestions", () => {
  test("list one event's suggestions, filter by status, and read one", async () => {
    const event = await newEvent();
    const a = await suggest(event, "budget", { budget: 90000 });
    const b = await suggest(event, "template", { template: "modern" });
    await discard(a);
    const all = await api("GET", `/api/ai/suggestions?event=${event._id}`);
    assert.equal(all.status, 200);
    assert.deepEqual(all.body.data.map((s) => s._id), [String(b._id), String(a._id)], "newest first");
    const pending = await api("GET", `/api/ai/suggestions?event=${event._id}&status=pending`);
    assert.deepEqual(pending.body.data.map((s) => s.kind), ["template"]);
    const one = await api("GET", `/api/ai/suggestions/${b._id}`);
    assert.deepEqual(one.body.data.changes, { template: "modern" });
    assert.equal(one.body.data.note, "Saves money.");
    assert.equal((await api("GET", "/api/ai/suggestions")).status, 400, "the event is required");
    assert.equal((await api("GET", `/api/ai/suggestions?event=${event._id}&status=maybe`)).status, 400);
  });

  test("someone else's suggestion or event answers 404; other roles 403; logged out 401", async () => {
    const event = await newEvent();
    const s = await suggest(event, "budget", { budget: 90000 });
    assert.equal(code(await api("GET", `/api/ai/suggestions/${s._id}`, undefined, OTHER_HOST)), "SUGGESTION_NOT_FOUND");
    assert.equal(code(await apply(s, OTHER_HOST)), "SUGGESTION_NOT_FOUND");
    assert.equal(code(await discard(s, OTHER_HOST)), "SUGGESTION_NOT_FOUND");
    assert.equal(code(await api("GET", `/api/ai/suggestions?event=${event._id}`, undefined, OTHER_HOST)), "EVENT_NOT_FOUND");
    assert.equal(code(await api("GET", "/api/ai/suggestions/not-an-id")), "SUGGESTION_NOT_FOUND");
    assert.equal((await apply(s, DONOR)).status, 403);
    assert.equal((await apply(s, null)).status, 401);
    assert.equal((await AiSuggestion.findById(s._id)).status, "pending");
  });
});
