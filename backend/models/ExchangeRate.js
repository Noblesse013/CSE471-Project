const mongoose = require("mongoose");

// The USD -> BDT rate an admin set (#77). One document (key "USD_BDT"); every change is also kept
// in ExchangeRateHistory. Read it through utils/exchangeRate.js (getCurrentRate), which falls back
// to USD_TO_BDT_RATE / the default rate while no admin has set one.
const exchangeRateSchema = new mongoose.Schema(
  {
    key: { type: String, enum: ["USD_BDT"], default: "USD_BDT", unique: true },
    // How many BDT one USD costs, e.g. 122.5.
    rate: { type: Number, required: true, min: 0 },
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null }
  },
  { timestamps: true, collection: "exchangerates" }
);

module.exports = mongoose.model("ExchangeRate", exchangeRateSchema);
