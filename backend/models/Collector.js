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
    // The login account and the approved coordinator who owns this collector (#82). They are
    // optional so Assignment 03's seeded collector records remain readable; collectors created
    // through the API always get both.
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", unique: true, sparse: true },
    coordinator: { type: mongoose.Schema.Types.ObjectId, ref: "User", index: true },
    // A one-time password-setup link. Only the hash is stored, and it is never sent by a list route.
    setupTokenHash: { type: String, select: false, index: true, sparse: true },
    setupTokenExpiresAt: { type: Date, select: false },
    // When the setup link was last emailed (#140): at most one email per collector per minute.
    setupLinkEmailedAt: { type: Date, select: false },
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
        delete ret.setupTokenHash;
        delete ret.setupTokenExpiresAt;
        delete ret.setupLinkEmailedAt;
        return ret;
      }
    }
  }
);

collectorSchema.index({ isActive: 1, availability: 1 });
collectorSchema.index({ coordinator: 1, isActive: 1 });

// A linked account must belong to a coordinator. The old Assignment 03 records have neither field.
collectorSchema.pre("validate", function requireOwnerForAccount(next) {
  if (this.user && !this.coordinator) return next(new Error("A collector account must belong to a coordinator."));
  next();
});

collectorSchema.statics.isEligible = function isEligible(collector) {
  return Boolean(collector && collector.isActive && collector.availability === "available");
};

module.exports = mongoose.model("Collector", collectorSchema);
module.exports.AVAILABILITY = AVAILABILITY;
module.exports.VEHICLE_TYPES = VEHICLE_TYPES;
