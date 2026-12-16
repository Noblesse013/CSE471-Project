const mongoose = require("mongoose");

// cash and sponsorship carry money; in_kind is goods or services (e.g. 20 kg rice, a sound system).
const CONTRIBUTION_KINDS = ["cash", "in_kind", "sponsorship"];
const MONEY_KINDS = ["cash", "sponsorship"];
const CONTRIBUTOR_TYPES = ["guest", "family", "friend", "sponsor", "organization"];
const CONTRIBUTION_STATUSES = ["pledged", "received", "cancelled"];
const PAYMENT_METHODS = ["cash", "bank_transfer", "mobile_banking", "sandbox_checkout"];
// Set only by the shared checkout (#78) after the gateway validated the payment on the server
// (utils/contributionPayments.js). The host can never pick it when marking a pledge received by hand.
const CHECKOUT_PAYMENT_METHOD = "sandbox_checkout";
const MANUAL_PAYMENT_METHODS = PAYMENT_METHODS.filter((m) => m !== CHECKOUT_PAYMENT_METHOD);

// A pledge is a promise. It only counts as money in hand once it is marked received.
const STATUS_TRANSITIONS = {
  pledged: ["received", "cancelled"],
  received: [],
  cancelled: []
};

const contributionSchema = new mongoose.Schema(
  {
    event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    contributorName: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    contributorType: { type: String, enum: CONTRIBUTOR_TYPES, required: true },
    kind: { type: String, enum: CONTRIBUTION_KINDS, required: true },
    // Money promised (cash / sponsorship). Never overwritten when the money arrives.
    pledgedAmount: { type: Number, min: 0, default: null },
    // Goods or services promised (in_kind).
    itemDescription: { type: String, trim: true, maxlength: 200, default: null },
    estimatedValue: { type: Number, min: 0, default: null },
    status: { type: String, enum: CONTRIBUTION_STATUSES, default: "pledged" },
    pledgedAt: { type: Date, required: true },
    // Filled in only when the contribution actually arrives, kept apart from the pledge.
    receivedAmount: { type: Number, min: 0, default: null },
    paymentMethod: { type: String, enum: PAYMENT_METHODS, default: null },
    receivedAt: { type: Date, default: null },
    // The checkout's transaction id (#78) when the money was paid online. One payment confirms at
    // most one contribution, and confirming the same payment again changes nothing.
    paymentTranId: { type: String, trim: true, maxlength: 100, default: null },
    cancellationReason: { type: String, trim: true, maxlength: 300, default: null },
    note: { type: String, trim: true, maxlength: 500, default: "" },
    // Same contributor + kind + amount/item. Used only to block a pledge being submitted twice.
    dedupeKey: { type: String, required: true, select: false },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true, collection: "eventcontributions" }
);

contributionSchema.index({ event: 1, status: 1 });
// While a pledge is open, an identical second pledge is rejected by the database itself,
// so even two requests sent at the same moment cannot both be saved.
contributionSchema.index(
  { event: 1, dedupeKey: 1 },
  { unique: true, partialFilterExpression: { status: "pledged" }, name: "one_open_identical_pledge" }
);

// A payment's transaction id can belong to only one contribution.
contributionSchema.index(
  { paymentTranId: 1 },
  { unique: true, partialFilterExpression: { paymentTranId: { $type: "string" } }, name: "one_contribution_per_payment" }
);

function dedupeKeyFor({ contributorName, kind, pledgedAmount, itemDescription }) {
  const what = MONEY_KINDS.includes(kind) ? String(pledgedAmount) : String(itemDescription).toLowerCase();
  return [kind, contributorName.trim().toLowerCase(), what].join("|");
}

module.exports = mongoose.model("Contribution", contributionSchema);
Object.assign(module.exports, {
  dedupeKeyFor,
  CONTRIBUTION_KINDS,
  MONEY_KINDS,
  CONTRIBUTOR_TYPES,
  CONTRIBUTION_STATUSES,
  PAYMENT_METHODS,
  CHECKOUT_PAYMENT_METHOD,
  MANUAL_PAYMENT_METHODS,
  STATUS_TRANSITIONS
});
