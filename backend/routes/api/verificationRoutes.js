const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const { requireLogin, requireRole } = require("../../middleware/requireAuth");
const { receiveFile } = require("../../utils/upload");
const { MAX_DOCUMENT_BYTES } = require("../../models/Provider");
const coordinators = require("../../controllers/coordinatorCredentialController");
const inbox = require("../../controllers/notificationInboxController");

// Coordinator verification proof and in-app notifications (#20).
// The admin review queue itself is in providerRoutes.js (/admin/credentials).
const router = express.Router();
const coordinator = requireRole("coordinator");

// Coordinator proof (multipart/form-data: "proofType" + "file"). The file route also lets admins in.
router.get("/coordinator/credential", coordinator, asyncHandler(coordinators.getMyCredential));
router.post("/coordinator/credential", coordinator, receiveFile("file", { maxBytes: MAX_DOCUMENT_BYTES }), asyncHandler(coordinators.submitProof));
router.get("/coordinator/credential/:id/file", requireLogin, asyncHandler(coordinators.getProofFile));

// The logged-in user's notifications (the bell)
router.get("/notifications", requireLogin, asyncHandler(inbox.listMyNotifications));
router.put("/notifications/read", requireLogin, asyncHandler(inbox.markMyNotificationsRead));

module.exports = router;
