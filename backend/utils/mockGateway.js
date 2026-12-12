// A stand-in for the SSLCOMMERZ sandbox, for LOCAL testing only (#97), for when the real sandbox
// can't be reached. Everything else stays real: the Payment record, the callbacks, the server-side
// validation (#79) and the purpose's "paid" step. Only SSLCOMMERZ's two answers are faked:
//   - the payment page (GET /api/payments/mock-gateway/:key), where you choose pay / fail / cancel
//   - the validation API answer, which exists only after "pay" was chosen on that page
//
// On ONLY with SSLCOMMERZ_MOCK=true in backend/.env, and never in production: it stays off when
// NODE_ENV=production or on Vercel (VERCEL is set), whatever the setting says.
const crypto = require("crypto");
const { ApiError } = require("./apiResponse");

const KEEP = 200; // sessions and answers kept in memory (a restart forgets them)
const sessions = new Map(); // sessionKey -> the fields our server sent to "SSLCOMMERZ"
const validations = new Map(); // val_id -> what the validation API answers

function mockEnabled() {
  if (String(process.env.SSLCOMMERZ_MOCK || "").trim().toLowerCase() !== "true") return false;
  if (process.env.NODE_ENV === "production" || process.env.VERCEL) return false;
  return true;
}

function remember(map, key, value) {
  map.set(key, value);
  if (map.size > KEEP) map.delete(map.keys().next().value);
}

const randomId = (prefix) => `${prefix}-${crypto.randomBytes(10).toString("hex").toUpperCase()}`;

// Like sslcommerz.createSession: returns { sessionKey, gatewayUrl }. The page is served by this
// backend, at the same address SSLCOMMERZ would send the browser back to.
function createMockSession(fields) {
  const sessionKey = randomId("MOCK");
  remember(sessions, sessionKey, { ...fields });
  const origin = new URL(fields.success_url).origin;
  return { sessionKey, gatewayUrl: `${origin}/api/payments/mock-gateway/${sessionKey}` };
}

// Like the validation API: a payment counts only if "pay" was chosen on the mock page.
function mockValidation(valId) {
  return validations.get(valId) || { status: "INVALID_TRANSACTION" };
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

function page(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(title)}</title>
<style>body{font-family:system-ui,sans-serif;background:#faf7f2;color:#1f2937;margin:0;padding:32px 16px}main{max-width:460px;margin:0 auto;background:#fff;border:1px solid #e5e7eb;border-radius:12px;padding:24px}
.tag{display:inline-block;background:#fef3c7;color:#92400e;border-radius:999px;padding:2px 10px;font-size:13px;font-weight:600}h1{font-size:24px;margin:12px 0 4px}p{line-height:1.5}.muted{color:#6b7280;font-size:14px}
form{margin:10px 0}button{width:100%;padding:12px;border-radius:8px;font-size:16px;cursor:pointer;border:1px solid #d1d5db;background:#fff}button.pay{background:#b45309;color:#fff;border-color:#b45309;font-weight:600}</style></head>
<body><main>${body}</main></body></html>`;
}

function readSession(req) {
  if (!mockEnabled()) throw new ApiError(404, "ROUTE_NOT_FOUND", "Not found.");
  const fields = sessions.get(String(req.params.key || ""));
  if (!fields) throw new ApiError(404, "PAYMENT_NOT_FOUND", "This test payment page has expired. Go back and click Pay online again.");
  return fields;
}

// GET /api/payments/mock-gateway/:key: the stand-in payment page.
function showPage(req, res) {
  const fields = readSession(req);
  const key = escapeHtml(req.params.key);
  const choice = (name, label, cls = "") =>
    `<form method="post" action="/api/payments/mock-gateway/${key}/${name}"><button class="${cls}" type="submit">${label}</button></form>`;
  res.type("html").send(page("Test payment (local)", `
<span class="tag">LOCAL TEST PAYMENT PAGE · no money</span>
<h1>Pay BDT ${escapeHtml(fields.total_amount)}</h1>
<p>${escapeHtml(fields.product_name || "Utshob payment")}</p>
<p class="muted">Reference: ${escapeHtml(fields.tran_id)}</p>
<p class="muted">This page stands in for the SSLCOMMERZ sandbox because <code>SSLCOMMERZ_MOCK=true</code> is set in backend/.env. Choose what the payment does:</p>
${choice("pay", "Pay (succeeds)", "pay")}
${choice("fail", "Make the payment fail")}
${choice("cancel", "Cancel and go back")}`));
}

// POST /api/payments/mock-gateway/:key/:choice: sends the browser back to our callback, the way
// SSLCOMMERZ does (a form post to success_url / fail_url / cancel_url).
function finish(req, res) {
  const fields = readSession(req);
  const choice = req.params.choice;
  if (!["pay", "fail", "cancel"].includes(choice)) throw new ApiError(404, "ROUTE_NOT_FOUND", "Not found.");
  sessions.delete(req.params.key);

  let target;
  const post = { tran_id: fields.tran_id };
  if (choice === "pay") {
    const valId = randomId("MOCKVAL");
    remember(validations, valId, {
      status: "VALID",
      tran_id: fields.tran_id,
      val_id: valId,
      amount: fields.total_amount,
      currency: fields.currency,
      currency_type: fields.currency,
      currency_amount: fields.total_amount,
      bank_tran_id: randomId("MOCKBANK"),
      card_type: "MOCK-Test payment",
      // Dhaka time, as SSLCOMMERZ sends it: "YYYY-MM-DD HH:mm:ss"
      tran_date: new Date(Date.now() + 6 * 60 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19)
    });
    Object.assign(post, { val_id: valId, status: "VALID", amount: fields.total_amount });
    target = fields.success_url;
  } else if (choice === "fail") {
    Object.assign(post, { status: "FAILED" });
    target = fields.fail_url;
  } else {
    Object.assign(post, { status: "CANCELLED" });
    target = fields.cancel_url;
  }

  const inputs = Object.entries(post).map(([name, value]) => `<input type="hidden" name="${escapeHtml(name)}" value="${escapeHtml(value)}">`).join("");
  res.type("html").send(page("Returning to Utshob…", `
<span class="tag">LOCAL TEST PAYMENT PAGE · no money</span>
<p>Returning to Utshob…</p>
<form id="back" method="post" action="${escapeHtml(target)}">${inputs}<button class="pay" type="submit">Continue</button></form>
<script>document.getElementById("back").submit()</script>`));
}

module.exports = { mockEnabled, createMockSession, mockValidation, showPage, finish };
