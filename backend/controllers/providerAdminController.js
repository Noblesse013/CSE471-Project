const Provider = require("../models/Provider");
const { ApiError } = require("../utils/apiResponse");
const { helpers } = require("./providerController");

const { bad, requireBody, optionalString, requireObjectId, findProvider, notify } = helpers;
const { CREDENTIAL_STATUSES } = Provider;

// There is no login yet: admin routes trust the x-user-role header. Replace with real auth later.
function requireAdmin(req, res, next) {
  const role = String(req.get("x-user-role") || "").trim().toLowerCase();
  if (role !== "admin") return next(new ApiError(403, "ADMIN_ONLY", "This endpoint needs the header x-user-role: admin."));
  next();
}

function reviewerName(req) {
  const name = String(req.get("x-user-name") || "").trim();
  return name ? name.slice(0, 100) : "admin";
}

function credentialSummary(provider) {
  const { credential } = provider;
  return {
    providerId: provider._id,
    name: provider.name,
    category: provider.category,
    email: provider.email,
    status: credential.status,
    documentsCount: credential.documents.length,
    submittedAt: credential.submittedAt,
    reviewedAt: credential.reviewedAt
  };
}

function credentialDetail(provider) {
  return {
    provider: {
      _id: provider._id,
      name: provider.name,
      category: provider.category,
      email: provider.email,
      phone: provider.phone,
      location: provider.location,
      isActive: provider.isActive
    },
    credential: provider.credential
  };
}

// GET /api/admin/credentials?status=pending   (status=all lists every provider)
async function listCredentials(req, res) {
  const status = req.query.status ?? "pending";
  if (status !== "all" && !CREDENTIAL_STATUSES.includes(status)) {
    throw bad(`status must be one of: all, ${CREDENTIAL_STATUSES.join(", ")}.`);
  }
  const filter = status === "all" ? {} : { "credential.status": status };
  // Oldest submissions first, so the review queue is first-come, first-served.
  const providers = await Provider.find(filter).sort({ "credential.submittedAt": 1, name: 1 });
  const data = providers.map(credentialSummary);
  res.json({ success: true, count: data.length, data });
}

// GET /api/admin/credentials/:providerId
async function getCredential(req, res) {
  const provider = await findProvider(req.params.providerId);
  res.json({ success: true, data: credentialDetail(provider) });
}

// Only a pending credential can be reviewed. The status check and the update happen in one
// database operation, so two admins clicking at the same time cannot both review it.
async function review(req, decision, extra) {
  requireObjectId(req.params.providerId, "provider id");
  const now = new Date();
  const set = {
    "credential.status": decision,
    "credential.reviewedAt": now,
    "credential.reviewedBy": reviewerName(req),
    ...extra
  };
  const provider = await Provider.findOneAndUpdate(
    { _id: req.params.providerId, "credential.status": "pending" },
    { $set: set },
    { new: true, runValidators: true }
  );
  if (!provider) {
    const existing = await findProvider(req.params.providerId); // 404 if missing
    throw new ApiError(
      409,
      "CREDENTIAL_NOT_PENDING",
      `Only pending credentials can be reviewed. This one is ${existing.credential.status}.`
    );
  }
  return provider;
}

// POST /api/admin/credentials/:providerId/approve   body (optional): { note }
async function approveCredential(req, res) {
  const body = req.body === undefined ? {} : requireBody(req);
  const note = optionalString(body, "note", { max: 1000 }) ?? "";
  const provider = await review(req, "approved", { "credential.reviewNote": note, "credential.rejectionReason": "" });

  notify(provider, "credential", "You are verified", note ? `Your documents were approved. Note: ${note}` : "Your documents were approved.");
  await provider.save();
  res.json({ success: true, message: "Credential approved.", data: credentialDetail(provider) });
}

// POST /api/admin/credentials/:providerId/reject   body: { reason }
async function rejectCredential(req, res) {
  const body = requireBody(req);
  const reason = optionalString(body, "reason", { required: true, min: 10, max: 1000 });
  const provider = await review(req, "rejected", { "credential.rejectionReason": reason, "credential.reviewNote": "" });

  notify(provider, "credential", "Documents rejected", `Reason: ${reason} Please upload corrected documents.`);
  await provider.save();
  res.json({ success: true, message: "Credential rejected.", data: credentialDetail(provider) });
}

module.exports = { requireAdmin, listCredentials, getCredential, approveCredential, rejectCredential };
