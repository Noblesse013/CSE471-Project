const mongoose = require("mongoose");
const { SHIFT_NAMES, MAX_PACKAGE_PRICE, MAX_INCLUSIONS } = require("./Provider");

// A host asks a vendor for a price for one event (#101, Module 3). The vendor answers with a
// version (price, what is included, how long it is valid); every revision is a NEW version in
// `revisions`, never an edit of an old one. The host approves one version, which locks the
// quotation. Quotations are never deleted: rejected, expired and withdrawn ones stay readable.
const QUOTATION_STATUSES = ["requested", "quoted", "revision_requested", "approved", "rejected", "expired", "withdrawn"];
// Statuses that still wait for someone. A host has at most one of these per event and provider.
const OPEN_STATUSES = ["requested", "quoted", "revision_requested"];

// THE transition table: which status can move to which. Anything else is refused with 409.
//   requested          -> quoted (vendor answers), rejected (vendor declines), withdrawn (host)
//   quoted             -> revision_requested / approved / rejected / withdrawn (host), expired (validity passed)
//   revision_requested -> quoted (vendor sends a new version), rejected (vendor declines), withdrawn (host)
const STATUS_TRANSITIONS = Object.freeze({
  requested: ["quoted", "rejected", "withdrawn"],
  quoted: ["revision_requested", "approved", "rejected", "withdrawn", "expired"],
  revision_requested: ["quoted", "rejected", "withdrawn"],
  approved: [],
  rejected: [],
  expired: [],
  withdrawn: []
});

const HISTORY_ACTIONS = ["requested", "quoted", "revised", "revision_requested", "approved", "rejected", "withdrawn", "expired"];
const ACTOR_ROLES = ["host", "vendor", "admin", "system"];
const MAX_GUESTS = 5000;
const MAX_NOTE = 1000;

// One version of the vendor's offer. Version 1 is the first quote; each revision adds the next.
const revisionSchema = new mongoose.Schema(
  {
    version: { type: Number, required: true, min: 1 },
    price: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_PACKAGE_PRICE,
      validate: { validator: Number.isInteger, message: "price must be whole taka." }
    },
    inclusions: { type: [{ type: String, trim: true, maxlength: 100 }], default: [] },
    // The last Dhaka day ("YYYY-MM-DD") the host can approve this version.
    validUntil: { type: String, required: true },
    note: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
    // The host's note asking for this revision (empty for version 1).
    requestNote: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
    createdAt: { type: Date, default: Date.now }
  },
  { _id: false }
);

// One status change or action. Append-only: entries are only ever $push-ed.
const historySchema = new mongoose.Schema(
  {
    action: { type: String, enum: HISTORY_ACTIONS, required: true },
    from: { type: String, enum: [...QUOTATION_STATUSES, null], default: null },
    to: { type: String, enum: QUOTATION_STATUSES, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    actorRole: { type: String, enum: ACTOR_ROLES, required: true },
    version: { type: Number, default: null },
    note: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
    at: { type: Date, default: Date.now }
  },
  { _id: false }
);

const quotationSchema = new mongoose.Schema(
  {
    host: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "Provider", required: true, index: true },
    // Copied from the provider when requested, so comparing by category works after it changes.
    category: { type: String, required: true },
    // Optional. The package the host asked about, copied so a later package change can't alter it.
    package: {
      id: { type: mongoose.Schema.Types.ObjectId, default: null },
      name: { type: String, trim: true, default: "" },
      pricingType: { type: String, default: null },
      price: { type: Number, default: null },
      // What the package would cost for guestCount at request time (utils/packagePrice.js).
      estimate: { type: Number, default: null }
    },
    date: { type: String, required: true },
    shift: { type: String, enum: SHIFT_NAMES, required: true },
    guestCount: { type: Number, required: true, min: 1, max: MAX_GUESTS },
    notes: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
    status: { type: String, enum: QUOTATION_STATUSES, default: "requested" },
    // true while the status is one of OPEN_STATUSES. The partial unique index below uses it so a
    // host can't open two quotations for the same event and provider, even with simultaneous requests.
    open: { type: Boolean, default: true },
    revisions: { type: [revisionSchema], default: [] },
    // The newest version number (0 until the vendor first answers). Updates check it, so a version
    // can only be approved while it is still the latest.
    currentVersion: { type: Number, default: 0, min: 0 },
    // The latest version's validUntil, kept here so expired quotes can be found with one query.
    validUntil: { type: String, default: null },
    // The host's note while a revision is requested; copied onto the next version, then cleared.
    revisionRequestNote: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
    approvedVersion: { type: Number, default: null },
    approvedAt: { type: Date, default: null },
    history: { type: [historySchema], default: [] }
  },
  { timestamps: true, collection: "quotations" }
);

quotationSchema.index({ event: 1, provider: 1 }, { unique: true, partialFilterExpression: { open: true } });
quotationSchema.index({ event: 1, status: 1 });

module.exports = mongoose.model("Quotation", quotationSchema);
Object.assign(module.exports, {
  QUOTATION_STATUSES,
  OPEN_STATUSES,
  STATUS_TRANSITIONS,
  HISTORY_ACTIONS,
  MAX_GUESTS,
  MAX_NOTE,
  MAX_INCLUSIONS,
  MAX_PRICE: MAX_PACKAGE_PRICE
});
