// The SSLCOMMERZ sandbox gateway (#78): the only file that talks to it. SANDBOX ONLY: no real money.
//
// Settings (backend/.env, never committed):
//   SSLCOMMERZ_STORE_ID, SSLCOMMERZ_STORE_PASSWORD   from developer.sslcommerz.com (sandbox store)
//   SSLCOMMERZ_BASE_URL   optional, default https://sandbox.sslcommerz.com (only sandbox hosts are accepted)
//   SSLCOMMERZ_MOCK=true  LOCAL TESTING ONLY: a stand-in payment page served by this backend, for when
//                         the sandbox can't be reached (utils/mockGateway.js). Ignored in production.
//
// Tests replace sslcommerz.request so the gateway is never called.
const { ApiError } = require("./apiResponse");
const mockGateway = require("./mockGateway");

const SANDBOX_URL = "https://sandbox.sslcommerz.com";
const TIMEOUT_MS = 20000;

// { storeId, storePassword, baseUrl }. 503 PAYMENT_NOT_SET_UP without a store; never a live gateway.
function gatewayConfig() {
  if (mockGateway.mockEnabled()) return { storeId: "mock", storePassword: "mock", baseUrl: "mock" };
  const storeId = (process.env.SSLCOMMERZ_STORE_ID || "").trim();
  const storePassword = (process.env.SSLCOMMERZ_STORE_PASSWORD || "").trim();
  if (!storeId || !storePassword) {
    throw new ApiError(503, "PAYMENT_NOT_SET_UP",
      "Online payment isn't set up on this server (SSLCOMMERZ_STORE_ID / SSLCOMMERZ_STORE_PASSWORD are missing).");
  }
  const baseUrl = (process.env.SSLCOMMERZ_BASE_URL || SANDBOX_URL).trim().replace(/\/+$/, "");
  let host;
  try {
    host = new URL(baseUrl).hostname;
  } catch {
    host = "";
  }
  if (!baseUrl.startsWith("https://") || !host.startsWith("sandbox.")) {
    throw new ApiError(503, "PAYMENT_NOT_SET_UP", "Only the SSLCOMMERZ sandbox may be used: no real money (SSLCOMMERZ_BASE_URL).");
  }
  return { storeId, storePassword, baseUrl };
}

// One HTTP call to the gateway. Returns the parsed JSON. Replaced in tests.
async function request(url, { method = "GET", form } = {}) {
  const res = await fetch(url, {
    method,
    headers: form ? { "Content-Type": "application/x-www-form-urlencoded" } : {},
    body: form ? new URLSearchParams(form).toString() : undefined,
    signal: AbortSignal.timeout(TIMEOUT_MS)
  });
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new Error(`SSLCOMMERZ answered ${res.status} with something that isn't JSON`);
  }
}

// Opens a payment session. `fields`: everything but the store credentials.
// Returns { sessionKey, gatewayUrl } or throws 502 CHECKOUT_UNAVAILABLE.
async function createSession(fields) {
  if (mockGateway.mockEnabled()) {
    console.warn("SSLCOMMERZ_MOCK=true: using the local test payment page, not the SSLCOMMERZ sandbox.");
    return mockGateway.createMockSession(fields);
  }
  const { storeId, storePassword, baseUrl } = gatewayConfig();
  let answer;
  try {
    answer = await module.exports.request(`${baseUrl}/gwprocess/v4/api.php`, {
      method: "POST",
      form: { store_id: storeId, store_passwd: storePassword, ...fields }
    });
  } catch (error) {
    console.error("SSLCOMMERZ session failed:", error.message);
    throw new ApiError(502, "CHECKOUT_UNAVAILABLE", "The payment page isn't answering right now. Please try again in a minute.");
  }
  if (!answer || answer.status !== "SUCCESS" || !answer.GatewayPageURL) {
    console.error("SSLCOMMERZ refused the session:", answer && (answer.failedreason || answer.status));
    const error = new ApiError(502, "CHECKOUT_UNAVAILABLE", "The payment page couldn't be opened. Please try again.");
    error.reason = (answer && answer.failedreason) || "session refused";
    throw error;
  }
  return { sessionKey: answer.sessionkey || null, gatewayUrl: answer.GatewayPageURL };
}

// Asks SSLCOMMERZ's validation API about a payment (#79). Returns its answer: status (VALID /
// VALIDATED for a good payment), tran_id, amount, currency, bank_tran_id, card_type, ...
// Throws 502 PAYMENT_CHECK_UNAVAILABLE when the gateway can't be asked (try again later).
async function validatePayment(valId) {
  if (mockGateway.mockEnabled()) return mockGateway.mockValidation(valId);
  const { storeId, storePassword, baseUrl } = gatewayConfig();
  const query = new URLSearchParams({ val_id: valId, store_id: storeId, store_passwd: storePassword, v: "1", format: "json" });
  try {
    return await module.exports.request(`${baseUrl}/validator/api/validationserverAPI.php?${query}`);
  } catch (error) {
    console.error("SSLCOMMERZ validation failed:", error.message);
    throw new ApiError(502, "PAYMENT_CHECK_UNAVAILABLE", "We couldn't check the payment with the bank yet. It will be checked again.");
  }
}

module.exports = { gatewayConfig, request, createSession, validatePayment, SANDBOX_URL };
