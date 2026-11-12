const mongoose = require("mongoose");

const AVAILABILITY = ["available", "busy", "off_duty"];
const VEHICLE_TYPES = ["on_foot", "bicycle", "motorbike", "car", "van"];

const collectorSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    phone: { type: String, required: true, trim: true, maxlength: 20 },
    email: { type: String, trim: true, lowercase: true, match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/ },
    serviceArea: { type: String, trim: true, maxlength: 80 },
    vehicleType: { type: String, enum: VEHICLE_TYPES, default: "motorbike" },
    // isActive = account is enabled; availability = current working state.
    isActive: { type: Boolean, default: true },
    availability: { type: String, enum: AVAILABILITY, default: "available" },
    telegramChatId: { type: String, trim: true, select: false },
    seedKey: { type: String, unique: true, sparse: true }
  },
  {
    timestamps: true,
    collection: "collectors",
    toJSON: {
      transform: (doc, ret) => {
        delete ret.__v;
        delete ret.telegramChatId;
        return ret;
      }
    }
  }
);

collectorSchema.index({ isActive: 1, availability: 1 });

collectorSchema.statics.isEligible = function isEligible(collector) {
  return Boolean(collector && collector.isActive && collector.availability === "available");
};

module.exports = mongoose.model("Collector", collectorSchema);
module.exports.AVAILABILITY = AVAILABILITY;
module.exports.VEHICLE_TYPES = VEHICLE_TYPES;
