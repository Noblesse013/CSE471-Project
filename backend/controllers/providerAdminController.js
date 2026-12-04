// The admin review queue (#20): vendors and coordinators waiting for verification, one list.
// Routes need a logged-in admin (requireRole("admin") in routes/api/providerRoutes.js).
// Every approve/reject goes through utils/verification.js (decideVerification), which keeps
// User.status in step, logs the decision and notifies the person.
const Provider = require("../models/Provider");
const CoordinatorCredential = require("../models/CoordinatorCredential");
const User = require("../models/User");
const VerificationLog = require("../models/VerificationLog");
const { ApiError } = require("../utils/apiResponse");
const { decideVerification } = require("../utils/verification");
const { helpers } = require("./providerController");
const { coordinatorCredentialView } = require("./coordinatorCredentialController");

const { bad, requireBody, optionalString, requireObjectId, credentialView } = helpers;
const { CREDENTIAL_STATUSES } = Provider;
const TYPES = ["all", "vendor", "coordinator"];

const userSummary = (user) => (user ? { _id: user._id, name: user.name, email: user.email, status: user.status } : null);

// One row of the queue. `id` is what the detail, approve and reject routes take.
function vendorRow(provider, owner) {
  const { credential } = provider;
  return {
    id: provider._id,
    kind: "vendor",
    providerId: provider._id,
    user: userSummary(owner),
    name: provider.name,
    email: provider.email,
    category: provider.category,
    status: credential.status,
    documentsCount: credential.documents.length,
    submittedAt: credential.submittedAt,
    reviewedAt: credential.reviewedAt
  };
}

function coordinatorRow(credential, user) {
  return {
    id: credential._id,
    kind: "coordinator",
    user: userSummary(user),
    name: user ? user.name : "",
    email: user ? user.email : "",
    coordinatorType: user ? user.coordinatorType : null,
    status: credential.status,
    documentsCount: 1,
    submittedAt: credential.submittedAt,
    reviewedAt: credential.reviewedAt
  };
}

// The decisions made about this account, newest first, with the admin's name.
async function history(userId) {
  const logs = await VerificationLog.find({ targetUser: userId }).sort({ decidedAt: -1 }).populate("admin", "name email");
  return logs.map((log) => ({
    _id: log._id,
    decision: log.decision,
    reason: log.reason,
    previousStatus: log.previousStatus,
    decidedAt: log.decidedAt,
    admin: log.admin ? { _id: log.admin._id, name: log.admin.name } : null
  }));
}

// :providerId is a Provider id (vendor) or a CoordinatorCredential id (coordinator), as in the queue.
async function findTarget(id) {
  requireObjectId(id, "id");
  const provider = await Provider.findById(id);
  if (provider) return { kind: "vendor", record: provider, user: await User.findById(provider.owner) };
  const credential = await CoordinatorCredential.findById(id);
  if (credential) return { kind: "coordinator", record: credential, user: await User.findById(credential.user) };
  throw new ApiError(404, "PROVIDER_NOT_FOUND", "No vendor or coordinator with this id.");
}

async function detail({ kind, record, user }) {
  const common = { id: record._id, kind, user: user ? user.toPublic() : null, history: user ? await history(user._id) : [] };
  if (kind === "coordinator") return { ...common, credential: coordinatorCredentialView(record) };
  return {
    ...common,
    provider: {
      _id: record._id,
      name: record.name,
      category: record.category,
      email: record.email,
      phone: record.phone,
      description: record.description,
      location: record.location,
      isActive: record.isActive,
      createdAt: record.createdAt
    },
    // Documents without their storage fields; admins open files through fileUrl (#19).
    credential: credentialView(record)
  };
}

// GET /api/admin/credentials?status=pending&type=all   (status=all lists everyone; type=vendor|coordinator)
async function listCredentials(req, res) {
  const status = req.query.status ?? "pending";
  const type = req.query.type ?? "all";
  if (status !== "all" && !CREDENTIAL_STATUSES.includes(status)) {
    throw bad(`status must be one of: all, ${CREDENTIAL_STATUSES.join(", ")}.`);
  }
  if (!TYPES.includes(type)) throw bad(`type must be one of: ${TYPES.join(", ")}.`);

  const rows = [];
  if (type !== "coordinator") {
    const providers = await Provider.find(status === "all" ? {} : { "credential.status": status });
    const owners = await User.find({ _id: { $in: providers.map((p) => p.owner) } });
    const byId = new Map(owners.map((u) => [String(u._id), u]));
    rows.push(...providers.map((p) => vendorRow(p, byId.get(String(p.owner)))));
  }
  if (type !== "vendor" && status !== "not_submitted") {
    const credentials = await CoordinatorCredential.find(status === "all" ? {} : { status });
    const users = await User.find({ _id: { $in: credentials.map((c) => c.user) } });
    const byId = new Map(users.map((u) => [String(u._id), u]));
    rows.push(...credentials.map((c) => coordinatorRow(c, byId.get(String(c.user)))));
  }
  // Oldest submissions first, so the queue is first come, first served. Never submitted go last.
  const time = (row) => (row.submittedAt ? new Date(row.submittedAt).getTime() : Infinity);
  rows.sort((a, b) => time(a) - time(b) || a.name.localeCompare(b.name));
  res.json({ success: true, count: rows.length, data: rows });
}

// GET /api/admin/credentials/:providerId   profile, documents (fileUrl) and decision history
async function getCredential(req, res) {
  res.json({ success: true, data: await detail(await findTarget(req.params.providerId)) });
}

// `from`: the statuses the decision may start from (decideVerification's default: pending only).
async function decide(req, decision, reason, { from } = {}) {
  const target = await findTarget(req.params.providerId);
  if (!target.user) throw new ApiError(409, "NOT_REVIEWABLE", "The account for this profile no longer exists.");
  if (from && from.includes("approved")) {
    // Revoking (#21) is for vendors only, and only while they are approved.
    if (target.kind !== "vendor") throw new ApiError(409, "NOT_REVOCABLE", "Only a vendor's approval can be revoked.");
    const status = target.record.credential.status;
    if (status !== "approved") throw new ApiError(409, "NOT_APPROVED", `Only approved vendors can be revoked. This one is ${status}.`);
  }
  const { record } = await decideVerification(target.user, decision, reason, req.user, from ? { from } : undefined);
  return detail({ ...target, record, user: await User.findById(target.user._id) });
}

// POST /api/admin/credentials/:providerId/approve   body (optional): { note }
async function approveCredential(req, res) {
  const body = req.body === undefined ? {} : requireBody(req);
  const note = optionalString(body, "note", { max: 1000 }) ?? "";
  res.json({ success: true, message: "Credential approved.", data: await decide(req, "approved", note) });
}

// POST /api/admin/credentials/:providerId/reject   body: { reason } (10 to 1000 characters)
async function rejectCredential(req, res) {
  const reason = optionalString(requireBody(req), "reason", { required: true, min: 10, max: 1000 });
  res.json({ success: true, message: "Credential rejected.", data: await decide(req, "rejected", reason) });
}

// POST /api/admin/credentials/:providerId/revoke   body: { reason } (10 to 1000 characters)   (#21)
// Takes back an approved vendor's approval: credential.status and User.status both become rejected
// (through decideVerification), the decision is logged, and the vendor is notified with the reason.
// The vendor is hidden from hosts at once. To be approved again they must resubmit their documents (#20).
async function revokeCredential(req, res) {
  const reason = optionalString(requireBody(req), "reason", { required: true, min: 10, max: 1000 });
  res.json({
    success: true,
    message: "Approval revoked. The vendor is hidden from hosts.",
    data: await decide(req, "rejected", reason, { from: ["approved"] })
  });
}

module.exports = { listCredentials, getCredential, approveCredential, rejectCredential, revokeCredential };
