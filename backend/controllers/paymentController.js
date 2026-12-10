// The shared checkout's routes (#78), mounted at /api/payments.
//
//   POST /sslcommerz/success | fail | cancel   SSLCOMMERZ sends the payer's browser here (a form
//                                               post). We record it and redirect to the result page.
//   POST /sslcommerz/ipn                        SSLCOMMERZ's server-to-server notice. Answers 200.
//   GET  /:tranId                               The payer's own payment, for the result page.
//
// Starting a payment isn't a route here: each feature has its own route that checks what is being
// paid for and calls startCheckout() (utils/checkout.js).
const Payment = require("../models/Payment");
const checkout = require("../utils/checkout");
const { ApiError } = require("../utils/apiResponse");

const BROWSER_RETURNS = ["success", "fail", "cancel"];

// The browser comes back from the payment page. Whatever happens, it lands on a result page.
async function gatewayReturn(req, res) {
  const kind = req.params.kind;
  if (!BROWSER_RETURNS.includes(kind)) throw new ApiError(404, "ROUTE_NOT_FOUND", "Not found.");
  let url;
  try {
    url = await checkout.handleGatewayCallback(kind, req.body || {});
  } catch (error) {
    console.error(`Payment ${kind} callback failed:`, error.message);
    url = checkout.resultUrl("failed", typeof (req.body || {}).tran_id === "string" ? req.body.tran_id : null);
  }
  res.redirect(303, url);
}

// IPN: the gateway retries until it gets a 200, so an error answers 500 and it will try again.
async function gatewayIpn(req, res) {
  await checkout.handleGatewayCallback("ipn", req.body || {});
  res.json({ success: true, received: true });
}

// The logged-in user's own payment. Anyone else's answers 404, like a missing one.
async function getPayment(req, res) {
  const tranId = String(req.params.tranId || "");
  const payment = tranId.length <= 100 ? await Payment.findOne({ tranId }) : null;
  if (!payment || String(payment.user) !== String(req.user._id)) {
    throw new ApiError(404, "PAYMENT_NOT_FOUND", "Payment not found.");
  }
  res.json({ success: true, data: await checkout.toPublic(payment) });
}

module.exports = { gatewayReturn, gatewayIpn, getPayment };
