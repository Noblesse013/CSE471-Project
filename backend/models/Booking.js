const mongoose = require("mongoose");
const { SHIFT_NAMES, HOSTING_CATEGORIES, MAX_PACKAGE_PRICE } = require("./Provider");
const { bookingReference } = require("../utils/slugs");

// A host books a provider for one event, day and shift (#101, Module 3). Made from an approved
// quotation (the price is that version's price) or straight from one of the provider's packages
// (the price is the package total). The price is always copied when the booking is made and never
// comes from the browser. Bookings are never deleted: cancelled ones stay readable with their history.
const BOOKING_STATUSES = ["pending", "confirmed", "cancelled", "completed"];
// Statuses that still hold the provider's time.
const ACTIVE_STATUSES = ["pending", "confirmed"];

// THE transition table: which status can move to which. Anything else is refused with 409.
//   pending   -> confirmed (vendor), cancelled (vendor declines, or host/vendor cancels)
//   confirmed -> cancelled (host or vendor, with a reason), completed (after the booking day)
const STATUS_TRANSITIONS = Object.freeze({
  pending: ["confirmed", "cancelled"],
  confirmed: ["cancelled", "completed"],
  cancelled: [],
  completed: []
});

const HISTORY_ACTIONS = ["created", "confirmed", "declined", "cancelled", "completed", "deposit_paid"];
const ACTOR_ROLES = ["host", "vendor", "admin", "system"];
const MAX_GUESTS = 5000;
const MAX_NOTE = 1000;

// One status change. Append-only: entries are only ever $push-ed.
const historySchema = new mongoose.Schema(
  {
    action: { type: String, enum: HISTORY_ACTIONS, required: true },
    from: { type: String, enum: [...BOOKING_STATUSES, null], default: null },
    to: { type: String, enum: BOOKING_STATUSES, required: true },
    actor: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    actorRole: { type: String, enum: ACTOR_ROLES, required: true },
    note: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
    at: { type: Date, default: Date.now }
  },
  { _id: false }
);

const bookingSchema = new mongoose.Schema(
  {
    // What people read out and type: BK-<year>-<6 letters> (utils/slugs.js). Set by the server
    // when the booking is made and never changed. The _id stays the booking's real id.
    reference: { type: String, default: undefined },
    host: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    provider: { type: mongoose.Schema.Types.ObjectId, ref: "Provider", required: true, index: true },
    event: { type: mongoose.Schema.Types.ObjectId, ref: "Event", required: true },
    // The approved quotation it was made from, or null for a booking straight from a package.
    quotation: { type: mongoose.Schema.Types.ObjectId, ref: "Quotation", default: null },
    quotationVersion: { type: Number, default: null },
    category: { type: String, required: true },
    package: {
      id: { type: mongoose.Schema.Types.ObjectId, default: null },
      name: { type: String, trim: true, default: "" }
    },
    date: { type: String, required: true },
    shift: { type: String, enum: SHIFT_NAMES, required: true },
    guestCount: { type: Number, required: true, min: 1, max: MAX_GUESTS },
    // Whole taka, copied when booked.
    price: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_PACKAGE_PRICE,
      validate: { validator: Number.isInteger, message: "price must be whole taka." }
    },
    notes: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
    status: { type: String, enum: BOOKING_STATUSES, default: "pending" },
    // true while pending or confirmed.
    active: { type: Boolean, default: true },
    // true while active AND the provider hosts events itself (venue, restaurant): its room can hold
    // one event per day and shift. The partial unique index below makes a second one impossible,
    // even with simultaneous requests. Caterers and planners can take several bookings at once.
    holdsSlot: { type: Boolean, default: false },
    confirmedAt: { type: Date, default: null },
    completedAt: { type: Date, default: null },
    // Who cancelled (or declined), when and why.
    cancellation: {
      by: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
      role: { type: String, enum: [...ACTOR_ROLES, null], default: null },
      reason: { type: String, trim: true, maxlength: MAX_NOTE, default: "" },
      at: { type: Date, default: null }
    },
    // The deposit (#101 phase C), recorded only after SSLCOMMERZ validated its payment. It is part
    // of the price, not added to it: the balance due is price - deposit.amountBdt.
    deposit: {
      amountBdt: { type: Number, min: 0, default: null },
      tranId: { type: String, default: null },
      paidAt: { type: Date, default: null }
    },
    history: { type: [historySchema], default: [] }
  },
  { timestamps: true, collection: "bookings" }
);

bookingSchema.index({ provider: 1, date: 1, shift: 1 }, { unique: true, partialFilterExpression: { holdsSlot: true } });
// An approved quotation can have only one active booking.
// One payment records at most one deposit.
bookingSchema.index({ "deposit.tranId": 1 }, { unique: true, partialFilterExpression: { "deposit.tranId": { $type: "string" } } });
bookingSchema.index({ quotation: 1 }, { unique: true, partialFilterExpression: { active: true, quotation: { $type: "objectId" } } });
bookingSchema.index({ reference: 1 }, { unique: true, partialFilterExpression: { reference: { $type: "string" } } });

bookingSchema.pre("validate", function assignReference() {
  if (!this.reference) this.reference = bookingReference(this.createdAt || new Date());
});

// Gives every booking without a reference one (records written around save(): seeds, older
// data). Returns how many it set. A clash with another reference just draws again.
bookingSchema.statics.assignMissingReferences = async function assignMissingReferences() {
  const missing = await this.find({ $or: [{ reference: { $exists: false } }, { reference: null }] }).select("createdAt").lean();
  for (const booking of missing) {
    for (let attempt = 0; ; attempt += 1) {
      try {
        await this.updateOne({ _id: booking._id }, { $set: { reference: bookingReference(booking.createdAt || new Date()) } }, { timestamps: false });
        break;
      } catch (error) {
        if (!(error && error.code === 11000) || attempt >= 4) throw error;
      }
    }
  }
  return missing.length;
};

// Does a booking of a provider in this category hold its day and shift?
const holdsSlotFor = (category) => HOSTING_CATEGORIES.includes(category);

module.exports = mongoose.model("Booking", bookingSchema);
Object.assign(module.exports, {
  BOOKING_STATUSES,
  ACTIVE_STATUSES,
  STATUS_TRANSITIONS,
  HISTORY_ACTIONS,
  MAX_GUESTS,
  MAX_NOTE,
  holdsSlotFor
});
