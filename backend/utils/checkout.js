// The ONE checkout for every payment in the app (#78): plans (#80), cash contributions (#97) and
// booking deposits. It uses the SSLCOMMERZ sandbox, so no real money is charged.
//
// A feature that takes money registers its purpose once, then starts a checkout:
//
//   const checkout = require("../utils/checkout");
//   checkout.registerPurpose("contribution", {
//     onPaid: async (payment) => { ... },          // run ONCE, after the backend verified the payment (#79)
//     returnPath: (payment) => `/events/${...}`    // where the result page sends the user afterwards
//   });
//   const { url } = await checkout.startCheckout({ user, purpose: "contribution", refId, amountBdt, productName });
//   res.json({ data: { url } });                   // the browser goes to the SSLCOMMERZ payment page
//
// SSLCOMMERZ then posts back to /api/payments/sslcommerz/{success,fail,cancel,ipn}
// (handleGatewayCallback). Marking a payment paid is #79's job (verifyPayment), and only after the
// backend has asked SSLCOMMERZ itself; the browser arriving on "success" is never enough.
const crypto = require("node:crypto");
const Payment = require("../models/Payment");
const sslcommerz = require("./sslcommerz");
const { ApiError } = require("./apiResponse");

const { PAYMENT_PURPOSES } = Payment;
const MIN_AMOUNT_BDT = 10; // SSLCOMMERZ's smallest payment
const MAX_AMOUNT_BDT = 500000;
// SSLCOMMERZ needs a phone number; the app doesn't collect one, and the sandbox moves no money.
const SANDBOX_PHONE = "01700000000";

const purposes = new Map();

// Registers what a purpose does once paid, and where its result page links back to.
function registerPurpose(purpose, { onPaid, returnPath } = {}) {
  if (!PAYMENT_PURPOSES.includes(purpose)) throw new Error(`registerPurpose: unknown purpose "${purpose}"`);
  if (typeof onPaid !== "function") throw new Error("registerPurpose: onPaid(payment) is required");
  purposes.set(purpose, { onPaid, returnPath: typeof returnPath === "function" ? returnPath : () => "/" });
}
const purposeOf = (name) => purposes.get(name) || null;

// Where the gateway sends the browser and its server-to-server notice (IPN).
// BACKEND_URL must be reachable by the browser; for IPN it must be public (e.g. a tunnel).
function backendUrl() {
  return (process.env.BACKEND_URL || `http://localhost:${process.env.PORT || 1024}`).trim().replace(/\/+$/, "");
}
// The React app: the first CLIENT_URL (the same setting CORS uses).
function frontendUrl() {
  const first = (process.env.CLIENT_URL || "http://localhost:5173").split(",").map((o) => o.trim()).find(Boolean);
  return (first || "http://localhost:5173").replace(/\/+$/, "");
}

const newTranId = () => `UTS-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(6).toString("hex").toUpperCase()}`;

function readAmount(amountBdt) {
  const cents = Math.round(Number(amountBdt) * 100);
  if (typeof amountBdt !== "number" || !Number.isFinite(amountBdt) || Math.abs(cents - amountBdt * 100) > 1e-6) {
    throw new ApiError(400, "VALIDATION_ERROR", "The amount must be in BDT with at most 2 decimals.");
  }
  if (amountBdt < MIN_AMOUNT_BDT || amountBdt > MAX_AMOUNT_BDT) {
    throw new ApiError(400, "AMOUNT_OUT_OF_RANGE", `Online payments must be between BDT ${MIN_AMOUNT_BDT} and BDT ${MAX_AMOUNT_BDT}.`);
  }
  return cents / 100;
}

// Creates the payment and opens the SSLCOMMERZ page. Returns { payment, url }.
//   user        the logged-in user paying ({ _id, name, email })
//   purpose     "subscription" | "contribution" | "booking_deposit" (registered with registerPurpose)
//   refId       what it pays for
//   amountBdt   the amount, decided by the server (never taken from the browser)
//   rateUsed    the USD -> BDT rate, for prices set in USD (#77); otherwise leave it out
//   productName shown on the payment page, e.g. "Contribution to Rafi & Nabila Wedding"
async function startCheckout({ user, purpose, refId, amountBdt, rateUsed = null, productName = "Utshob payment" }) {
  if (!purposeOf(purpose)) throw new Error(`startCheckout: purpose "${purpose}" isn't registered`);
  const amount = readAmount(amountBdt);
  sslcommerz.gatewayConfig(); // 503 before anything is stored, if the store isn't set up

  const payment = await Payment.create({ user: user._id, purpose, refId, amountBdt: amount, rateUsed, tranId: newTranId() });
  const callback = (kind) => `${backendUrl()}/api/payments/sslcommerz/${kind}`;
  try {
    const { sessionKey, gatewayUrl } = await sslcommerz.createSession({
      total_amount: amount.toFixed(2),
      currency: "BDT",
      tran_id: payment.tranId,
      success_url: callback("success"),
      fail_url: callback("fail"),
      cancel_url: callback("cancel"),
      ipn_url: callback("ipn"),
      cus_name: user.name || "Utshob user",
      cus_email: user.email || "user@example.com",
      cus_add1: "Dhaka",
      cus_city: "Dhaka",
      cus_postcode: "1000",
      cus_country: "Bangladesh",
      cus_phone: SANDBOX_PHONE,
      shipping_method: "NO",
      num_of_item: "1",
      product_name: String(productName).slice(0, 100),
      product_category: purpose,
      product_profile: "general",
      value_a: purpose
    });
    payment.gateway.sessionKey = sessionKey;
    await payment.save();
    return { payment, url: gatewayUrl };
  } catch (error) {
    await Payment.updateOne({ _id: payment._id, status: "initiated" }, {
      $set: { status: "failed", failureReason: `The payment page couldn't be opened: ${error.reason || error.code || "error"}`.slice(0, 300) }
    });
    throw error;
  }
}

// The result page for a payment: /payment/{success,failed,cancelled}?tran=...
function resultUrl(result, tranId) {
  const query = tranId ? `?tran=${encodeURIComponent(tranId)}` : "";
  return `${frontendUrl()}/payment/${result}${query}`;
}

// Hook for #79: checks a payment with SSLCOMMERZ and marks it paid. Until #79 is in, nothing is
// marked paid: the payment stays "initiated" and its result page says it's being confirmed.
async function verifyPayment(payment) {
  return payment;
}

// SSLCOMMERZ posted to success, fail, cancel or ipn. Records it and returns the result page URL to
// send the browser to. Never marks a payment paid by itself (see verifyPayment).
//   body: the posted form (tran_id, val_id, status, ...). Only tran_id and val_id are used.
async function handleGatewayCallback(kind, body = {}) {
  const tranId = typeof body.tran_id === "string" ? body.tran_id.trim() : "";
  const valId = typeof body.val_id === "string" ? body.val_id.trim().slice(0, 100) : null;
  const payment = tranId ? await Payment.findOne({ tranId }) : null;
  if (!payment) return resultUrl("failed", null);

  await Payment.updateOne({ _id: payment._id }, {
    $push: { callbacks: { $each: [{ kind, status: String(body.status || "").slice(0, 40), valId }], $slice: -20 } }
  });

  if (kind === "fail" || kind === "cancel") {
    // Only an open payment that isn't paid. A later confirmed payment still wins (#79).
    await Payment.updateOne({ _id: payment._id, status: "initiated" }, {
      $set: kind === "fail"
        ? { status: "failed", failureReason: "The payment didn't go through at the gateway." }
        : { status: "cancelled", failureReason: "The payment was cancelled on the payment page." }
    });
    return resultUrl(kind === "fail" ? "failed" : "cancelled", tranId);
  }

  // success or ipn: keep the val_id, then let #79 check it with SSLCOMMERZ.
  if (valId && payment.status !== "paid") {
    await Payment.updateOne({ _id: payment._id, status: { $ne: "paid" } }, { $set: { "gateway.valId": valId } });
  }
  const checked = await module.exports.verifyPayment(await Payment.findById(payment._id), { valId });
  if (checked && checked.status === "failed") return resultUrl("failed", tranId);
  return resultUrl("success", tranId);
}

// What the result page may show the payer: never gateway ids or other people's payments.
function toPublic(payment) {
  const purpose = purposeOf(payment.purpose);
  return {
    tranId: payment.tranId,
    purpose: payment.purpose,
    amountBdt: payment.amountBdt,
    currency: payment.currency,
    status: payment.status,
    failureReason: payment.status === "paid" ? null : payment.failureReason,
    paidAt: payment.paidAt,
    createdAt: payment.createdAt,
    returnPath: purpose ? purpose.returnPath(payment) : "/"
  };
}

module.exports = {
  registerPurpose,
  purposeOf,
  startCheckout,
  handleGatewayCallback,
  verifyPayment,
  toPublic,
  resultUrl,
  frontendUrl,
  backendUrl,
  MIN_AMOUNT_BDT,
  MAX_AMOUNT_BDT
};
