const mongoose = require("mongoose");
const { CREDENTIAL_STATUSES, CREDENTIAL_FILE_TYPES, MAX_DOCUMENT_BYTES } = require("./Provider");

// A coordinator's proof for the admin review (#20): one document, either the orphanage's
// registration or a letter from the outreach organization. The file is private in Cloudinary
// (utils/upload.js); the storage fields are never sent to the browser.
// `status` is the main approval status, like Provider.credential.status for vendors, and
// User.status mirrors it. Only utils/verification.js approves or rejects.
const PROOF_TYPES = ["orphanage_registration", "organization_letter"];

const proofFileSchema = new mongoose.Schema(
  {
    fileName: { type: String, trim: true, maxlength: 200, default: "" },
    publicId: { type: String, required: true, trim: true, maxlength: 300 },
    resourceType: { type: String, enum: ["image", "raw"], required: true },
    deliveryType: { type: String, enum: ["authenticated"], default: "authenticated" },
    format: { type: String, trim: true, maxlength: 20, default: "" },
    mimeType: { type: String, enum: CREDENTIAL_FILE_TYPES, required: true },
    bytes: { type: Number, min: 0, max: MAX_DOCUMENT_BYTES, required: true },
    uploadedAt: { type: Date, required: true, default: Date.now }
  },
  { _id: false }
);

const coordinatorCredentialSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    proofType: { type: String, enum: PROOF_TYPES, required: true },
    document: { type: proofFileSchema, required: true },
    status: { type: String, enum: CREDENTIAL_STATUSES.filter((s) => s !== "not_submitted"), default: "pending" },
    submittedAt: { type: Date, required: true, default: Date.now },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User", default: null },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
    rejectionReason: { type: String, trim: true, maxlength: 1000, default: "" }
  },
  { timestamps: true, collection: "coordinatorcredentials", optimisticConcurrency: true }
);

coordinatorCredentialSchema.index({ status: 1, submittedAt: 1 });

module.exports = mongoose.model("CoordinatorCredential", coordinatorCredentialSchema);
module.exports.PROOF_TYPES = PROOF_TYPES;
