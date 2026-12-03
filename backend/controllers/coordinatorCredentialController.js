// Coordinator verification proof (#20). An orphanage or outreach coordinator uploads ONE proof
// document (orphanage registration or an organization letter). Uploading sends it to the admin
// queue; uploading again replaces the file and sends it back to review. Only an admin approves
// (utils/verification.js); a coordinator can never set their own status.
const mongoose = require("mongoose");
const CoordinatorCredential = require("../models/CoordinatorCredential");
const { CREDENTIAL_FILE_TYPES, MAX_DOCUMENT_BYTES } = require("../models/Provider");
const { ApiError } = require("../utils/apiResponse");
const { uploadFile, deleteFile, sendPrivateFile } = require("../utils/upload");
const { markForReview } = require("../utils/verification");
const { helpers } = require("./providerController");

const { PROOF_TYPES } = CoordinatorCredential;
const { cleanFileName } = helpers;

// What the coordinator and admins see. The storage fields are never sent: the file is opened
// through fileUrl, an API route with a login check.
function coordinatorCredentialView(credential) {
  if (!credential) {
    return { _id: null, status: "not_submitted", proofType: null, document: null, submittedAt: null, reviewedAt: null, reviewNote: "", rejectionReason: "" };
  }
  const { document: doc } = credential;
  return {
    _id: credential._id,
    status: credential.status,
    proofType: credential.proofType,
    document: {
      fileName: doc.fileName,
      mimeType: doc.mimeType,
      bytes: doc.bytes,
      uploadedAt: doc.uploadedAt,
      fileUrl: `/api/coordinator/credential/${credential._id}/file`
    },
    submittedAt: credential.submittedAt,
    reviewedAt: credential.reviewedAt,
    reviewNote: credential.reviewNote,
    rejectionReason: credential.rejectionReason
  };
}

// GET /api/coordinator/credential   (the logged-in coordinator's own proof and status)
async function getMyCredential(req, res) {
  const credential = await CoordinatorCredential.findOne({ user: req.user._id });
  res.json({ success: true, data: coordinatorCredentialView(credential) });
}

// POST /api/coordinator/credential   multipart/form-data: "proofType" + one file in "file"
// PDF, JPG or PNG (checked from the file's bytes), at most 4 MB, stored privately in Cloudinary.
// The proof and the account both become pending, so it shows in the admin queue (again).
async function submitProof(req, res) {
  const proofType = req.body && req.body.proofType;
  if (!PROOF_TYPES.includes(proofType)) {
    throw new ApiError(400, "VALIDATION_ERROR", `proofType must be one of: ${PROOF_TYPES.join(", ")}.`);
  }
  const existing = await CoordinatorCredential.findOne({ user: req.user._id });

  const stored = await uploadFile(req.file, {
    folder: `utshob/coordinators/${req.user._id}`,
    allowedTypes: CREDENTIAL_FILE_TYPES,
    maxBytes: MAX_DOCUMENT_BYTES,
    privateFile: true
  });
  const now = new Date();
  const document = {
    fileName: cleanFileName(req.file.originalname, proofType),
    publicId: stored.publicId,
    resourceType: stored.resourceType,
    deliveryType: stored.deliveryType,
    format: stored.format,
    mimeType: stored.type,
    bytes: stored.bytes,
    uploadedAt: now
  };
  const oldFile = existing && { ...existing.document.toObject() };
  const credential = existing || new CoordinatorCredential({ user: req.user._id });
  // Saves only if no admin decided since it was read (otherwise 409, see below).
  if (existing) credential.$where = { status: existing.status };
  credential.set({
    proofType,
    document,
    status: "pending",
    submittedAt: now,
    reviewedAt: null,
    reviewedBy: null,
    reviewNote: "",
    rejectionReason: ""
  });
  try {
    await credential.save();
  } catch (error) {
    await deleteFile(stored.publicId, stored.resourceType, stored.deliveryType); // nothing points to it
    if (error instanceof mongoose.Error.VersionError || error.name === "DocumentNotFoundError" || error.code === 11000) {
      throw new ApiError(409, "CREDENTIAL_CHANGED", "Your proof changed at the same time. Reload and try again.");
    }
    throw error;
  }
  await markForReview(req.user._id);
  if (oldFile) await deleteFile(oldFile.publicId, oldFile.resourceType, oldFile.deliveryType);

  res.status(existing ? 200 : 201).json({
    success: true,
    message: existing ? "Proof replaced. An admin will review it." : "Proof uploaded. An admin will review it.",
    data: coordinatorCredentialView(credential)
  });
}

// GET /api/coordinator/credential/:id/file   (the coordinator it belongs to, or an admin)
// Streams the private file. No file link is ever sent or logged.
async function getProofFile(req, res) {
  const { id } = req.params;
  if (!/^[0-9a-fA-F]{24}$/.test(id)) throw new ApiError(400, "INVALID_ID", "Invalid id.");
  const credential = await CoordinatorCredential.findById(id);
  const mine = credential && String(credential.user) === String(req.user._id);
  if (req.user.role !== "admin" && !mine) {
    // The same answer whether it exists or not, so ids cannot be probed.
    throw new ApiError(403, "FORBIDDEN", "Only the coordinator and admins can open this file.");
  }
  if (!credential) throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
  await sendPrivateFile(res, credential.document);
}

module.exports = { getMyCredential, submitProof, getProofFile, coordinatorCredentialView };
