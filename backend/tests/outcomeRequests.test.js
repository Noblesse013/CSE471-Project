const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const OutcomeRequest = require("../models/OutcomeRequest");
const { readOutcomeRequest } = require("../utils/outcomeRequests");

// #99 Corrections and destination changes are requests that an admin reviews (Round 6 foundation).
// This tests the request model and its validation; approvals and routes come later.

let mongod;

const currentCoordinator = () => new mongoose.Types.ObjectId();
const deliveryFor = (overrides = {}) => ({
  deliveredQuantity: 20,
  unit: "kg",
  coordinator: currentCoordinator(),
  ...overrides
});
const correction = (parts, overrides = {}) => ({
  type: "correction",
  reason: "The kitchen entered the wrong amount.",
  parts,
  ...overrides
});
const destination = (overrides = {}) => ({
  type: "destination_change",
  reason: "Another coordinator can use the rest.",
  destinationCoordinator: String(new mongoose.Types.ObjectId()),
  quantity: 2,
  ...overrides
});

before(async () => {
  mongod = await MongoMemoryServer.create();
  const uri = mongod.getUri();
  assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/, "tests must only use the local in-memory database");
  await mongoose.connect(uri, { dbName: "utshob_outcome_requests_test" });
  await OutcomeRequest.syncIndexes();
});

beforeEach(async () => {
  await OutcomeRequest.deleteMany({});
});

after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

describe("readOutcomeRequest: corrections", () => {
  test("takes the parts to correct and the reason", () => {
    const delivery = deliveryFor();
    const res = readOutcomeRequest(
      correction({ accepted: 14, disputed: 1 }),
      { delivery, remaining: 5, unit: "kg" }
    );
    assert.deepEqual(res.request, {
      type: "correction",
      reason: "The kitchen entered the wrong amount.",
      parts: { accepted: 14, disputed: 1 },
      destinationCoordinator: null,
      quantity: null
    });
  });

  test("refuses a missing reason, an unknown part, bad amounts and extra fields", () => {
    const delivery = deliveryFor();
    const read = (body) => readOutcomeRequest(body, { delivery, remaining: 5, unit: "kg" });
    assert.match(read(correction({ accepted: 14 }, { reason: "  " })).error, /why/);
    assert.match(read(correction({})).error, /at least one/);
    assert.match(read(correction({ eaten: 1 })).error, /not a part/);
    assert.match(read(correction({ accepted: -1 })).error, /0 or more/);
    assert.match(read(correction({ accepted: "14" })).error, /0 or more/);
    assert.match(read(correction({ accepted: 0 })).error, /above 0/);
    assert.match(read(correction({ accepted: 21 })).error, /more than the 20 delivered/);
    assert.match(read(correction({ accepted: 1 }, { quantity: 1 })).error, /can't be sent with a correction/);
    assert.equal(read(correction({ accepted: 0.5 })).error, undefined, "kg can have decimals");
    assert.match(
      readOutcomeRequest(correction({ accepted: 0.5 }), { delivery: deliveryFor({ unit: "plate" }), remaining: 5, unit: "plate" }).error,
      /whole number/
    );
  });
});

describe("readOutcomeRequest: destination changes", () => {
  test("takes the new coordinator and an amount within what remains", () => {
    const delivery = deliveryFor();
    const body = destination();
    const res = readOutcomeRequest(body, { delivery, remaining: 5, unit: "kg" });
    assert.equal(res.request.destinationCoordinator, body.destinationCoordinator);
    assert.equal(res.request.quantity, 2);
    assert.equal(res.request.parts, null);
  });

  test("refuses a bad coordinator, the current coordinator, too much, and extra fields", () => {
    const delivery = deliveryFor();
    const read = (body, remaining = 5) => readOutcomeRequest(body, { delivery, remaining, unit: "kg" });
    assert.match(read(destination({ destinationCoordinator: "not-an-id" })).error, /Choose the coordinator/);
    assert.match(read(destination({ destinationCoordinator: String(delivery.coordinator) })).error, /already with/);
    assert.match(read(destination({ quantity: 6 })).error, /Only 5 kg/);
    assert.match(read(destination(), 0).error, /no remaining/);
    assert.match(read(destination({ quantity: 0 })).error, /more than 0/);
    assert.match(read(destination({ quantity: "2" })).error, /more than 0/);
    assert.match(read(destination({ parts: { accepted: 1 } })).error, /can't be sent with a destination change/);
    assert.match(
      readOutcomeRequest(destination({ quantity: 1.5 }), { delivery: deliveryFor({ unit: "box" }), remaining: 5, unit: "box" }).error,
      /whole number/
    );
  });
});

describe("the OutcomeRequest model", () => {
  test("saves a pending request with its parts", async () => {
    const request = await OutcomeRequest.create({
      delivery: new mongoose.Types.ObjectId(),
      requestedBy: new mongoose.Types.ObjectId(),
      type: "correction",
      reason: "The kitchen entered the wrong amount.",
      parts: { accepted: 14, disputed: 1 }
    });
    assert.equal(request.status, "pending");
    assert.equal(request.parts.accepted, 14);
    assert.equal(request.parts.disputed, 1);
    assert.equal(request.parts.shortage, undefined, "only the named parts are stored");
    assert.equal(request.decision, null);
    assert.ok(request.createdAt);
  });

  test("refuses an unknown type and a negative part", async () => {
    const base = {
      delivery: new mongoose.Types.ObjectId(),
      requestedBy: new mongoose.Types.ObjectId(),
      reason: "Wrong amount."
    };
    await assert.rejects(
      OutcomeRequest.create({ ...base, type: "refund" }),
      (error) => error.name === "ValidationError"
    );
    await assert.rejects(
      OutcomeRequest.create({ ...base, type: "correction", parts: { accepted: -1 } }),
      (error) => error.name === "ValidationError"
    );
  });

  test("an approval needs a decision note", async () => {
    const request = await OutcomeRequest.create({
      delivery: new mongoose.Types.ObjectId(),
      requestedBy: new mongoose.Types.ObjectId(),
      type: "correction",
      reason: "Wrong amount.",
      parts: { accepted: 14 }
    });
    request.status = "approved";
    request.decision = { by: new mongoose.Types.ObjectId(), at: new Date() };
    await assert.rejects(request.save(), (error) => error.name === "ValidationError");

    request.decision.note = "Checked the delivery note and approved.";
    await request.save();
    assert.equal((await OutcomeRequest.findById(request._id)).status, "approved");
  });
});
