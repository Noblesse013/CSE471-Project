const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const providers = require("../../controllers/providerController");
const admin = require("../../controllers/providerAdminController");
const search = require("../../controllers/providerSearchController");

const { authenticate } = require("../../middleware/authenticate");

const router = express.Router();

// Profiles and credential documents
router.post("/providers", asyncHandler(providers.createProvider));
router.get("/providers", asyncHandler(providers.listProviders));
router.get("/providers/:id", asyncHandler(providers.getProvider));
router.put("/providers/:id", asyncHandler(providers.updateProvider));
router.post("/providers/:id/documents", asyncHandler(providers.submitDocument));

// Packages
router.get("/providers/:id/packages", asyncHandler(providers.listPackages));
router.post("/providers/:id/packages", asyncHandler(providers.createPackage));
router.put("/providers/:id/packages/:packageId", asyncHandler(providers.updatePackage));
router.delete("/providers/:id/packages/:packageId", asyncHandler(providers.deletePackage));

// Capacity
router.get("/providers/:id/capacity", asyncHandler(providers.getCapacity));
router.put("/providers/:id/capacity", asyncHandler(providers.updateCapacity));
router.post("/providers/:id/capacity/check", asyncHandler(providers.checkCapacity));

// Availability
router.get("/providers/:id/availability", asyncHandler(providers.getAvailability));
router.post("/providers/:id/availability/blackout-dates", asyncHandler(providers.addBlackoutDate));
router.delete("/providers/:id/availability/blackout-dates/:date", asyncHandler(providers.removeBlackoutDate));
router.put("/providers/:id/availability/shifts/:shift", asyncHandler(providers.updateShift));

// Notifications
router.get("/providers/:id/notifications", asyncHandler(providers.listNotifications));
router.put("/providers/:id/notifications", asyncHandler(providers.updateNotifications));

// Admin credential review with a verified bearer principal
router.get("/admin/credentials", authenticate, admin.requireAdmin, asyncHandler(admin.listCredentials));
router.get("/admin/credentials/:providerId", authenticate, admin.requireAdmin, asyncHandler(admin.getCredential));
router.post("/admin/credentials/:providerId/approve", authenticate, admin.requireAdmin, asyncHandler(admin.approveCredential));
router.post("/admin/credentials/:providerId/reject", authenticate, admin.requireAdmin, asyncHandler(admin.rejectCredential));

// Location lookup and provider matching
router.get("/locations/search", asyncHandler(search.searchLocations));
router.get("/search/providers", asyncHandler(search.searchProviders));

module.exports = router;
