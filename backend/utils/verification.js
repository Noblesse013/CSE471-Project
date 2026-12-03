// Approving and rejecting vendors and coordinators (#20). This is the ONLY place that changes an
// account's verification, so the two statuses can never disagree:
//   - vendors:      Provider.credential.status (the main status, #35)  +  User.status
//   - coordinators: CoordinatorCredential.status (the main status)     +  User.status
// approved -> User.status "active"; rejected -> "rejected"; pending (in review) -> "pending".
//
//   const { decideVerification } = require("../utils/verification");
//   await decideVerification(user, "rejected", "Trade license expired.", req.user);
//   // #21: also reject someone who is already approved
//   await decideVerification(user, "rejected", reason, req.user, { from: ["pending", "approved"] });
//
// Every decision is written to VerificationLog (admin user id, decision, reason, time) and the
// person gets an in-app notification (utils/notify.js).
const Provider = require("../models/Provider");
const CoordinatorCredential = require("../models/CoordinatorCredential");
const User = require("../models/User");
const VerificationLog = require("../models/VerificationLog");
const { ApiError } = require("./apiResponse");
const { notify } = require("./notify");

const USER_STATUS_FOR = { approved: "active", rejected: "rejected", pending: "pending", not_submitted: "pending" };
const KIND_FOR_ROLE = { vendor: "vendor", coordinator: "coordinator" };

const notReviewable = (status) =>
  new ApiError(409, "CREDENTIAL_NOT_PENDING", `Only pending credentials can be reviewed. This one is ${status}.`);

// The record that holds the main status: the vendor's Provider or the coordinator's credential.
async function findRecord(kind, userId) {
  if (kind === "vendor") {
    const provider = await Provider.findOne({ owner: userId });
    return provider && { doc: provider, status: provider.credential.status };
  }
  const credential = await CoordinatorCredential.findOne({ user: userId });
  return credential && { doc: credential, status: credential.status };
}

/**
 * Approves or rejects a vendor or coordinator.
 * @param {object} targetUser  the User being reviewed (a vendor or coordinator)
 * @param {"approved"|"rejected"} decision
 * @param {string} reason      required when rejecting; an optional note when approving
 * @param {object} adminUser   the logged-in admin (req.user)
 * @param {{ from?: string[] }} [options]  statuses a decision may start from (default: pending only)
 * @returns {Promise<{ kind: string, record: object, log: object }>} the updated Provider or CoordinatorCredential
 * Errors: 403 FORBIDDEN / SELF_REVIEW, 400 VALIDATION_ERROR (no reason), 409 NOT_REVIEWABLE,
 * NOTHING_TO_REVIEW, CREDENTIAL_NOT_PENDING (also when another admin decided first).
 */
async function decideVerification(targetUser, decision, reason, adminUser, { from = ["pending"] } = {}) {
  if (decision !== "approved" && decision !== "rejected") throw new Error(`Unknown decision: ${decision}`);
  if (!adminUser || adminUser.role !== "admin") throw new ApiError(403, "FORBIDDEN", "Only admins can approve or reject accounts.");
  if (!targetUser) throw new ApiError(404, "USER_NOT_FOUND", "This account no longer exists.");
  if (String(targetUser._id) === String(adminUser._id)) {
    throw new ApiError(403, "SELF_REVIEW", "You can't review your own account. Ask another admin.");
  }
  const kind = KIND_FOR_ROLE[targetUser.role];
  if (!kind) throw new ApiError(409, "NOT_REVIEWABLE", "Only vendor and coordinator accounts are reviewed.");
  const text = String(reason || "").trim().slice(0, 1000);
  if (decision === "rejected" && !text) throw new ApiError(400, "VALIDATION_ERROR", "reason is required when rejecting.");

  const found = await findRecord(kind, targetUser._id);
  if (!found) throw new ApiError(409, "NOTHING_TO_REVIEW", "This account has not sent any documents yet.");
  if (!from.includes(found.status)) throw notReviewable(found.status);

  // The status check and the change are one database operation: if another admin decided (or the
  // person resubmitted) since we read it, nothing changes and this answers 409.
  const now = new Date();
  const review = {
    reviewedAt: now,
    reviewedBy: kind === "vendor" ? String(adminUser._id) : adminUser._id,
    reviewNote: decision === "approved" ? text : "",
    rejectionReason: decision === "rejected" ? text : ""
  };
  let record;
  if (kind === "vendor") {
    const title = decision === "approved" ? "You are verified" : "Documents rejected";
    const message = decision === "approved"
      ? (text ? `Your documents were approved. Note: ${text}` : "Your documents were approved.")
      : `Reason: ${text} Please upload corrected documents.`;
    record = await Provider.findOneAndUpdate(
      { _id: found.doc._id, "credential.status": found.status },
      {
        $set: { "credential.status": decision, ...Object.fromEntries(Object.entries(review).map(([k, v]) => [`credential.${k}`, v])) },
        $inc: { __v: 1 },
        $push: {
          notifications: {
            $each: [{ type: "credential", title, message: message.slice(0, 1000), read: false, createdAt: now }],
            $slice: -Provider.MAX_NOTIFICATIONS
          }
        }
      },
      { new: true, runValidators: true }
    );
  } else {
    record = await CoordinatorCredential.findOneAndUpdate(
      { _id: found.doc._id, status: found.status },
      { $set: { status: decision, ...review }, $inc: { __v: 1 } },
      { new: true, runValidators: true }
    );
  }
  if (!record) {
    const latest = await findRecord(kind, targetUser._id);
    throw notReviewable(latest ? latest.status : "gone");
  }

  await User.updateOne({ _id: targetUser._id }, { $set: { status: USER_STATUS_FOR[decision] } });
  const log = await VerificationLog.create({
    targetUser: targetUser._id,
    kind,
    decision,
    reason: text,
    admin: adminUser._id,
    previousStatus: found.status,
    decidedAt: now
  });
  await notify(targetUser._id, decision === "approved" ? "You are approved." : `Rejected: ${text}`);
  return { kind, record, log };
}

// Puts an account back in the admin's queue after it (re)submits documents: User.status -> pending.
// Called right after the Provider credential or CoordinatorCredential was set to pending.
// It can only ever lower an account to pending, never approve it.
async function markForReview(userId) {
  await User.updateOne({ _id: userId, role: { $in: User.ROLES_NEEDING_VERIFICATION } }, { $set: { status: "pending" } });
}

module.exports = { decideVerification, markForReview, USER_STATUS_FOR };
