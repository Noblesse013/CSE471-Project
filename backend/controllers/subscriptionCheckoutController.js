// Buying a plan (#80). The rules live in utils/subscriptionPayments.js; see docs/SUBSCRIPTION_CHECKOUT.md.
const { startPlanCheckout } = require("../utils/subscriptionPayments");
const { requireObjectBody, rejectUnknownFields } = require("../utils/eventHelpers");

// POST /api/subscriptions/checkout { plan } (hosts, decision #91) -> the SSLCOMMERZ page to open.
// The amount is worked out on the server; the browser only names the plan.
async function startCheckout(req, res) {
  const body = requireObjectBody(req.body);
  rejectUnknownFields(body, ["plan"]);
  const { url, purchase, payment } = await startPlanCheckout(req.user, body.plan);
  res.status(201).json({
    success: true,
    data: { url, tranId: payment.tranId, plan: purchase.plan, amountBdt: purchase.amountBdt, rateUsed: purchase.rateUsed }
  });
}

module.exports = { startCheckout };
