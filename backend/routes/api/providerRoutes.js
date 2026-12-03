const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const providers = require("../../controllers/providerController");
const admin = require("../../controllers/providerAdminController");
const search = require("../../controllers/providerSearchController");

const { authenticate } = require("../../middleware/authenticate");
const { receiveFile } = require("../../utils/upload");
const { requireRole } = require("../../middleware/requireAuth");
// owner: the logged-in vendor who owns :id (else 403). visible: approved, or seen by its owner/an admin (else 404).
const { requireProviderOwner: owner, requireVisibleProvider: visible } = require("../../middleware/providerAccess");

const router = express.Router();
const vendor = requireRole("vendor");

// Profiles and credential documents
router.post("/providers", vendor, asyncHandler(providers.createProvider));
router.get("/providers", asyncHandler(providers.listProviders));
router.get("/providers/me", vendor, asyncHandler(providers.getMyProvider)); // before /providers/:id
router.get("/providers/:id", visible, asyncHandler(providers.getProvider));
router.put("/providers/:id", owner, asyncHandler(providers.updateProvider));
router.post("/providers/:id/documents", owner, asyncHandler(providers.submitDocument));

// Photos (multipart/form-data, field "photo"). The owner check runs before the file is read.
router.post("/providers/:id/photos", owner, receiveFile("photo"), asyncHandler(providers.addPhoto));
router.delete("/providers/:id/photos/:photoId", owner, asyncHandler(providers.removePhoto));

// Packages (#17). Hosts see active packages of approved providers; the owner sees all.
router.get("/providers/:id/packages", visible, asyncHandler(providers.listPackages));
router.post("/providers/:id/packages", owner, asyncHandler(providers.createPackage));
router.put("/providers/:id/packages/:packageId", owner, asyncHandler(providers.updatePackage));
router.delete("/providers/:id/packages/:packageId", owner, asyncHandler(providers.deactivatePackage)); // deactivates, never deletes

// Capacity
router.get("/providers/:id/capacity", visible, asyncHandler(providers.getCapacity));
router.put("/providers/:id/capacity", owner, asyncHandler(providers.updateCapacity));
router.post("/providers/:id/capacity/check", visible, asyncHandler(providers.checkCapacity));

// Availability
router.get("/providers/:id/availability", visible, asyncHandler(providers.getAvailability));
router.post("/providers/:id/availability/blackout-dates", owner, asyncHandler(providers.addBlackoutDate));
router.delete("/providers/:id/availability/blackout-dates/:date", owner, asyncHandler(providers.removeBlackoutDate));
router.put("/providers/:id/availability/shifts/:shift", owner, asyncHandler(providers.updateShift));

// Notifications (private to the owner)
router.get("/providers/:id/notifications", owner, asyncHandler(providers.listNotifications));
router.put("/providers/:id/notifications", owner, asyncHandler(providers.updateNotifications));

// Admin credential review with a verified bearer principal
router.get("/admin/credentials", authenticate, admin.requireAdmin, asyncHandler(admin.listCredentials));
router.get("/admin/credentials/:providerId", authenticate, admin.requireAdmin, asyncHandler(admin.getCredential));
router.post("/admin/credentials/:providerId/approve", authenticate, admin.requireAdmin, asyncHandler(admin.approveCredential));
router.post("/admin/credentials/:providerId/reject", authenticate, admin.requireAdmin, asyncHandler(admin.rejectCredential));

// Location lookup and provider matching
router.get("/locations/search", asyncHandler(search.searchLocations));
router.get("/search/providers", asyncHandler(search.searchProviders));

module.exports = router;
