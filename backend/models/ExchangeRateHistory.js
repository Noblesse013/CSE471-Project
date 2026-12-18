const mongoose = require("mongoose");

// One change of the USD -> BDT rate (#77): who changed it, from what, to what, and when.
// Written only by utils/exchangeRate.js (setRate). The app never updates or deletes these rows.
const exchangeRateHistorySchema = new mongoose.Schema(
  {
    // The rate in use before the change (the default rate if no admin had set one yet).
    oldRate: { type: Number, required: true, min: 0 },
    newRate: { type: Number, required: true, min: 0 },
    // "default" when oldRate came from USD_TO_BDT_RATE / the built-in default, "admin" otherwise.
    oldSource: { type: String, enum: ["admin", "default"], required: true },
    admin: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    changedAt: { type: Date, default: Date.now }
  },
  { collection: "exchangeratehistories" }
);

exchangeRateHistorySchema.index({ changedAt: -1 });

module.exports = mongoose.model("ExchangeRateHistory", exchangeRateHistorySchema);
