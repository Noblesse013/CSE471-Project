const { test, before, after, beforeEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const express = require("express");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

const gemini = require("../utils/gemini");
const AiRequest = require("../models/AiRequest");
const aiRoutes = require("../routes/api/aiRoutes");
const { apiNotFound, apiErrorHandler } = require("../middleware/apiErrors");

// #68: the Gemini helper and the monthly AI request limit. Gemini itself is never called:
// gemini.callGemini is replaced in every test.

function buildApp() {
  const app = express();
  app.use((req, res, next) => {
    const header = req.get("x-test-user");
    req.user = header ? JSON.parse(header) : null;
    next();
  });
  app.use("/api/ai", aiRoutes);
  app.use("/api", apiNotFound);
  app.use("/api", apiErrorHandler);
  return app;
}

const HOST = { _id: "64f000000000000000000001", name: "Demo Host", role: "host", status: "active" };
const OTHER_HOST = { _id: "64f000000000000000000002", name: "Other Host", role: "host", status: "active" };
const DONOR = { _id: "64f000000000000000000003", name: "Donor", role: "donor", status: "active" };
const LIMIT = gemini.STARTER_AI_REQUESTS_PER_MONTH;

const realCallGemini = gemini.callGemini;
const realFetch = global.fetch;
let calls;
// Makes Gemini answer `text` (or fail with `error`) and records each prompt it was sent.
function geminiAnswers(text, error) {
  gemini.callGemini = async (prompt) => {
    calls.push(prompt);
    if (error) throw error;
    return text;
  };
}
const hasOptions = (json) => (Array.isArray(json.options) ? null : "options must be a list");
const ask = (user = HOST, kind = "budget") => gemini.askGemini(user, kind, "Suggest budget options as JSON.", { check: hasOptions });

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    return true;
  });
}

let mongod;
let server;
let base;
const savedEnv = {};

before(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri(), { dbName: "utshob_gemini_test" });
  server = buildApp().listen(0, "127.0.0.1");
  await once(server, "listening");
  base = `http://127.0.0.1:${server.address().port}`;
  for (const key of ["GEMINI_API_KEY", "GEMINI_MODEL", "GEMINI_TIMEOUT_MS"]) savedEnv[key] = process.env[key];
});

after(async () => {
  gemini.callGemini = realCallGemini;
  global.fetch = realFetch;
  for (const [key, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  server.close();
  await mongoose.disconnect();
  await mongod.stop();
});

beforeEach(async () => {
  await AiRequest.deleteMany({});
  calls = [];
  process.env.GEMINI_API_KEY = "test-key";
  delete process.env.GEMINI_MODEL;
  delete process.env.GEMINI_TIMEOUT_MS;
  geminiAnswers(JSON.stringify({ options: [{ name: "Simple", total: 90000 }] }));
});

async function usage(user) {
  const res = await realFetch(`${base}/api/ai/usage`, { headers: user ? { "X-Test-User": JSON.stringify(user) } : {} });
  return { status: res.status, body: await res.json() };
}

describe("askGemini", () => {
  test("returns the checked JSON answer and counts the request", async () => {
    const { answer, usage: after1 } = await ask();
    assert.deepEqual(answer, { options: [{ name: "Simple", total: 90000 }] });
    assert.equal(after1.used, 1);
    assert.equal(after1.limit, LIMIT);
    assert.equal(calls.length, 1);
    const logged = await AiRequest.findOne().lean();
    assert.equal(logged.ok, true);
    assert.equal(logged.kind, "budget");
    assert.equal(String(logged.user), HOST._id);
  });

  test("Gemini down or slow: 502, the request is logged as failed and doesn't count", async () => {
    geminiAnswers(null, new Error("The operation was aborted due to timeout"));
    await rejectsWith(ask(), 502, "AI_UNAVAILABLE");
    const logged = await AiRequest.findOne().lean();
    assert.equal(logged.ok, false);
    assert.equal(logged.errorCode, "AI_UNAVAILABLE");
    assert.equal((await gemini.aiUsage(HOST)).used, 0);
  });

  test("an answer that isn't JSON, or has the wrong shape, is an error and doesn't count", async () => {
    for (const text of ["Sure! Here are some options...", "[1, 2]", "null", JSON.stringify({ choices: [] })]) {
      geminiAnswers(text);
      await rejectsWith(ask(), 502, "AI_BAD_ANSWER");
    }
    assert.equal((await gemini.aiUsage(HOST)).used, 0);
    assert.equal(await AiRequest.countDocuments({ ok: false, errorCode: "AI_BAD_ANSWER" }), 4);
  });

  test("a check that throws is treated as a wrong shape", async () => {
    const check = (json) => json.options.map((o) => o.total.toFixed(0)) && null;
    geminiAnswers(JSON.stringify({ options: [{ name: "No total" }] }));
    await rejectsWith(gemini.askGemini(HOST, "budget", "p", { check }), 502, "AI_BAD_ANSWER");
  });

  test(`the ${LIMIT + 1}th request in a month is refused with an upgrade message, without calling Gemini`, async () => {
    for (let i = 0; i < LIMIT; i++) await ask();
    assert.equal(calls.length, LIMIT);
    await assert.rejects(ask(), (error) => {
      assert.equal(error.status, 403);
      assert.equal(error.code, "PLAN_LIMIT_REACHED");
      assert.match(error.message, new RegExp(`all ${LIMIT} AI requests`));
      assert.match(error.message, /Upgrade your plan/);
      return true;
    });
    assert.equal(calls.length, LIMIT, "Gemini was not called");
    assert.equal(await AiRequest.countDocuments(), LIMIT, "the refused request isn't logged");
    // Another host's limit is separate.
    await ask(OTHER_HOST);
  });

  test("failed requests leave room: after failures the host still gets all their requests", async () => {
    geminiAnswers(null, new Error("503 from Gemini"));
    for (let i = 0; i < 3; i++) await rejectsWith(ask(), 502, "AI_UNAVAILABLE");
    geminiAnswers(JSON.stringify({ options: [] }));
    for (let i = 0; i < LIMIT; i++) await ask();
    await rejectsWith(ask(), 403, "PLAN_LIMIT_REACHED");
  });

  test("requests at the same moment can't go over the limit", async () => {
    for (let i = 0; i < LIMIT - 2; i++) await ask();
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => ask()));
    const worked = results.filter((r) => r.status === "fulfilled").length;
    assert.ok(worked <= 2, `${worked} requests worked with only 2 left`);
    for (const r of results.filter((x) => x.status === "rejected")) assert.equal(r.reason.code, "PLAN_LIMIT_REACHED");
    assert.ok((await gemini.aiUsage(HOST)).used <= LIMIT);
  });

  test("requests from last month don't count", async () => {
    const { start } = gemini.dhakaMonth();
    const lastMonth = new Date(start.getTime() - 60 * 1000);
    await AiRequest.collection.insertMany(Array.from({ length: LIMIT }, () => (
      { user: new mongoose.Types.ObjectId(HOST._id), kind: "budget", event: null, ok: true, errorCode: null, createdAt: lastMonth }
    )));
    const { usage: now } = await ask();
    assert.equal(now.used, 1);
  });

  test("without GEMINI_API_KEY: 503 AI_NOT_SET_UP, nothing logged, Gemini not called", async () => {
    delete process.env.GEMINI_API_KEY;
    await rejectsWith(ask(), 503, "AI_NOT_SET_UP");
    assert.equal(calls.length, 0);
    assert.equal(await AiRequest.countDocuments(), 0);
  });

  test("a programming mistake (unknown kind, no check) fails loudly", async () => {
    await assert.rejects(gemini.askGemini(HOST, "poem", "p", { check: hasOptions }), /unknown kind/);
    await assert.rejects(gemini.askGemini(HOST, "budget", "p"), /check/);
    assert.equal(calls.length, 0);
  });
});

describe("dhakaMonth", () => {
  test("months follow Dhaka time (UTC+6), not UTC", () => {
    // 31 Dec 2026, 19:00 UTC is already 1 Jan 2027, 01:00 in Dhaka.
    const newYear = gemini.dhakaMonth(new Date("2026-12-31T19:00:00Z"));
    assert.equal(newYear.start.toISOString(), "2026-12-31T18:00:00.000Z");
    assert.equal(newYear.resetsOn, "2027-02-01");
    // 31 Dec 2026, 17:59 UTC is still 31 Dec in Dhaka.
    const december = gemini.dhakaMonth(new Date("2026-12-31T17:59:00Z"));
    assert.equal(december.start.toISOString(), "2026-11-30T18:00:00.000Z");
    assert.equal(december.resetsOn, "2027-01-01");
  });
});

describe("callGemini (the HTTP call, with fetch replaced)", () => {
  test("sends the key in a header (never the URL), asks for JSON, and returns the answer text", async () => {
    process.env.GEMINI_API_KEY = "secret-key";
    process.env.GEMINI_MODEL = "test-model";
    let sent;
    global.fetch = async (url, options) => {
      sent = { url, options };
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: "{\"options\"" }, { text: ": []}" }] } }] }), { status: 200 });
    };
    try {
      assert.equal(await realCallGemini("Hello"), "{\"options\": []}");
    } finally {
      global.fetch = realFetch;
    }
    assert.match(sent.url, /\/models\/test-model:generateContent$/);
    assert.doesNotMatch(sent.url, /secret-key/);
    assert.equal(sent.options.headers["x-goog-api-key"], "secret-key");
    const body = JSON.parse(sent.options.body);
    assert.equal(body.generationConfig.responseMimeType, "application/json");
    assert.equal(body.contents[0].parts[0].text, "Hello");
    assert.ok(sent.options.signal, "the call has a timeout");
  });

  test("an error status or an empty answer throws", async () => {
    for (const response of [
      () => new Response("{}", { status: 429 }),
      () => new Response(JSON.stringify({ candidates: [] }), { status: 200 })
    ]) {
      global.fetch = async () => response();
      try {
        await assert.rejects(realCallGemini("Hello"));
      } finally {
        global.fetch = realFetch;
      }
    }
  });
});

describe("GET /api/ai/usage", () => {
  test("shows used, limit and when the count resets", async () => {
    await ask();
    await ask();
    const res = await usage(HOST);
    assert.equal(res.status, 200);
    assert.deepEqual(res.body.data, { used: 2, limit: LIMIT, resetsOn: gemini.dhakaMonth().resetsOn });
    assert.equal((await usage(OTHER_HOST)).body.data.used, 0, "each host has their own count");
  });

  test("hosts only: logged out is 401, other roles 403", async () => {
    assert.equal((await usage(null)).status, 401);
    assert.equal((await usage(DONOR)).status, 403);
  });
});
