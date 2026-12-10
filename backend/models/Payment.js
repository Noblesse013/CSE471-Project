const mongoose = require("mongoose");

// One payment through the shared SSLCOMMERZ sandbox checkout (#78). Every feature that takes
// money (plans #80, cash contributions #97, booking deposits) creates these with startCheckout()
// in utils/checkout.js; nothing else writes them.
//
// status: initiated -> paid | failed | cancelled. Only the backend's check with SSLCOMMERZ (#79)
// sets "paid"; the browser coming back to a "success" page never does.
const PAYMENT_PURPOSES = Object.freeze(["subscription", "contribution", "booking_deposit"]);
const PAYMENT_STATUSES = Object.freeze(["initiated", "paid", "failed", "cancelled"]);
// A payment that can still change. paid is final; failed and cancelled can still become paid if
// SSLCOMMERZ later confirms the money arrived (#79), so a real payment is never lost.
const OPEN_STATUSES = Object.freeze(["initiated", "failed", "cancelled"]);

const paymentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    purpose: { type: String, enum: PAYMENT_PURPOSES, required: true },
    // What it pays for: the subscription, contribution or booking id.
    refId: { type: mongoose.Schema.Types.ObjectId, required: true },
    amountBdt: {
      type: Number,
      required: true,
      // Positive, with at most 2 decimals (10.1 * 100 isn't exactly 1010 in floating point).
      validate: { validator: (v) => v > 0 && Math.abs(Math.round(v * 100) - v * 100) < 1e-6, message: "amountBdt must be a positive BDT amount." }
    },
    currency: { type: String, enum: ["BDT"], default: "BDT" },
    // The USD -> BDT rate used for a price set in USD (plans, #77). null when the price was in BDT.
    rateUsed: { type: Number, min: 0, default: null },
    // Our id for the payment, sent to SSLCOMMERZ as tran_id.
    tranId: { type: String, required: true, unique: true },
    status: { type: String, enum: PAYMENT_STATUSES, default: "initiated" },
    // What SSLCOMMERZ gave back: its session, the validation id (val_id) and the bank's transaction id.
    gateway: {
      sessionKey: { type: String, default: null },
      valId: { type: String, default: null },
      bankTranId: { type: String, default: null },
      cardType: { type: String, default: null }
    },
    failureReason: { type: String, trim: true, maxlength: 300, default: null },
    paidAt: { type: Date, default: null },
    // The purpose's "paid" step (#79), run once by whichever callback marked the payment paid.
    // If it fails (e.g. the pledge was cancelled meanwhile) the money is still paid: the error is
    // kept here for someone to review or refund.
    fulfilledAt: { type: Date, default: null },
    fulfillmentError: { type: String, trim: true, maxlength: 300, default: null },
    // Each gateway call that reached us (success, fail, cancel, ipn), for checking a payment later.
    callbacks: {
      type: [{ kind: String, status: String, valId: String, at: { type: Date, default: Date.now }, _id: false }],
      default: []
    }
  },
  { timestamps: true, collection: "payments" }
);

paymentSchema.index({ purpose: 1, refId: 1, status: 1 });

module.exports = mongoose.model("Payment", paymentSchema);
Object.assign(module.exports, { PAYMENT_PURPOSES, PAYMENT_STATUSES, OPEN_STATUSES });
