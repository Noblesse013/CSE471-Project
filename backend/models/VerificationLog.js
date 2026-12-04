const mongoose = require("mongoose");

// One admin decision on a vendor or coordinator (#20). Written by utils/verification.js only and
// never changed afterwards, so it is the history of who approved or rejected whom, and why.
const verificationLogSchema = new mongoose.Schema({
  targetUser: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  kind: { type: String, enum: ["vendor", "coordinator"], required: true },
  decision: { type: String, enum: ["approved", "rejected"], required: true },
  // The rejection reason, or the admin's optional note when approving.
  reason: { type: String, trim: true, maxlength: 1000, default: "" },
  // The logged-in admin's user id, never a typed name.
  admin: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
  // The status before the decision: "pending", or "approved" when #21 rejects an approved account.
  previousStatus: { type: String, required: true },
  decidedAt: { type: Date, required: true, default: Date.now }
});

module.exports = mongoose.model("VerificationLog", verificationLogSchema);
