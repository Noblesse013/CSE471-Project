const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");

const {
  canPostFood,
  canRequestFood,
  requireFoodRequester
} = require("../middleware/foodAccess");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// A tiny app with one route guarded the way the food-request routes will be (#26).
function buildApp() {
  const app = express();
  app.use(express.json());
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.post("/api/food-requests", requireFoodRequester, (req, res) => res.status(201).json({ success: true }));
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

let server;
let base;

const ACTIVE_COORDINATOR = { _id: "64b000000000000000000011", role: "coordinator", status: "active" };
const PENDING_COORDINATOR = { _id: "64b000000000000000000012", role: "coordinator", status: "pending" };
const REJECTED_COORDINATOR = { _id: "64b000000000000000000013", role: "coordinator", status: "rejected" };
const DONOR = { _id: "64b000000000000000000014", role: "donor", status: "active" };
const HOST = { _id: "64b000000000000000000015", role: "host", status: "active" };

async function request(user) {
  const headers = {};
  if (user) headers["X-Test-User"] = JSON.stringify(user);
  const res = await fetch(`${base}/api/food-requests`, { method: "POST", headers });
  const body = await res.json();
  return { status: res.status, body };
}

before(async () => {
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  if (server) server.close();
});

test("#23 helpers follow the same rules as the middleware", () => {
  assert.equal(canPostFood(DONOR), true);
  assert.equal(canPostFood(HOST), true);
  assert.equal(canPostFood(ACTIVE_COORDINATOR), false);
  assert.equal(canPostFood(null), false);

  assert.equal(canRequestFood(ACTIVE_COORDINATOR), true);
  assert.equal(canRequestFood(PENDING_COORDINATOR), false);
  assert.equal(canRequestFood(REJECTED_COORDINATOR), false);
  assert.equal(canRequestFood(DONOR), false);
  assert.equal(canRequestFood(null), false);
});

test("#23 only an approved coordinator can request food", async () => {
  const loggedOut = await request(null);
  assert.equal(loggedOut.status, 401);
  assert.match(loggedOut.body.error.message, /please log in/i);

  const donor = await request(DONOR);
  assert.equal(donor.status, 403);
  assert.equal(donor.body.error.code, "NOT_ALLOWED");
  assert.match(donor.body.error.message, /only approved coordinators/i);

  const pending = await request(PENDING_COORDINATOR);
  assert.equal(pending.status, 403);
  assert.equal(pending.body.error.code, "ACCOUNT_NOT_APPROVED");
  assert.match(pending.body.error.message, /waiting for admin approval/i);

  const rejected = await request(REJECTED_COORDINATOR);
  assert.equal(rejected.status, 403);
  assert.equal(rejected.body.error.code, "ACCOUNT_NOT_APPROVED");
  assert.match(rejected.body.error.message, /contact an admin/i);

  const active = await request(ACTIVE_COORDINATOR);
  assert.equal(active.status, 201);
  assert.equal(active.body.success, true);
});
