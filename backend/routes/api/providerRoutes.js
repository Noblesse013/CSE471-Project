const express = require("express");
const { rateLimit, MemoryStore } = require("express-rate-limit");
const { asyncHandler, ApiError } = require("../../utils/apiResponse");
const providers = require("../../controllers/providerController");
const admin = require("../../controllers/providerAdminController");
const search = require("../../controllers/providerSearchController");

const { receiveFile } = require("../../utils/upload");
const { requireRole } = require("../../middleware/requireAuth");
// owner: the logged-in vendor who owns :id (else 403). visible: bookable (#21), or seen by its owner/an admin (else 404).
const {
  requireProviderOwner: owner,
  requireProviderOwnerOrAdmin: ownerOrAdmin,
  requireVisibleProvider: visible
} = require("../../middleware/providerAccess");
const Provider = require("../../models/Provider");
const { isSlug } = require("../../utils/slugs");
const { MAX_DOCUMENT_BYTES } = Provider;

const router = express.Router();
const vendor = requireRole("vendor");

// Every /providers/:id route also takes the profile's slug, now or from before a rename
// (/api/providers/radisson-blu-water-garden-dhaka). It is swapped for the real id here, so the
// access checks and handlers below only ever see ids. An unknown slug is 404.
router.param("id", async (req, res, next, value) => {
  try {
    const slug = typeof value === "string" ? value.toLowerCase() : value;
    if (!isSlug(slug)) return next();
    const id = await Provider.idForSlug(slug);
    if (!id) return next(new ApiError(404, "PROVIDER_NOT_FOUND", "Provider not found."));
    req.params.id = String(id);
    next();
  } catch (error) {
    next(error);
  }
});

// Profiles and credential documents
router.post("/providers", vendor, asyncHandler(providers.createProvider));
router.get("/providers", asyncHandler(providers.listProviders));
router.get("/providers/me", vendor, asyncHandler(providers.getMyProvider)); // before /providers/:id
router.get("/providers/:id", visible, asyncHandler(providers.getProvider));
router.get("/providers/:id/reviews", visible, asyncHandler(providers.listProviderReviews));
router.put("/providers/:id", owner, asyncHandler(providers.updateProvider));
// Credential documents (#19): private files. Upload is multipart/form-data ("type" + "file").
router.post("/providers/:id/documents", owner, receiveFile("file", { maxBytes: MAX_DOCUMENT_BYTES }), asyncHandler(providers.submitDocument));
router.post("/providers/:id/documents/submit", owner, asyncHandler(providers.submitForReview));
router.get("/providers/:id/documents/:documentId/file", ownerOrAdmin, asyncHandler(providers.getDocumentFile));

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

// Admin review queue (#20): vendors and coordinators. Logged-in admins only (401 / 403 otherwise).
// :providerId is the `id` from the queue: a provider id or a coordinator credential id.
const adminOnly = requireRole("admin");
router.get("/admin/credentials", adminOnly, asyncHandler(admin.listCredentials));
router.get("/admin/credentials/:providerId", adminOnly, asyncHandler(admin.getCredential));
router.post("/admin/credentials/:providerId/approve", adminOnly, asyncHandler(admin.approveCredential));
router.post("/admin/credentials/:providerId/reject", adminOnly, asyncHandler(admin.rejectCredential));
// Revoke an approved vendor (#21): body { reason }. The vendor is hidden from hosts at once.
router.post("/admin/credentials/:providerId/revoke", adminOnly, asyncHandler(admin.revokeCredential));

// Location lookup and provider matching
router.get("/locations/search", asyncHandler(search.searchLocations));
router.get("/search/providers", asyncHandler(search.searchProviders));

// Event search (#98): logged-in hosts only (401 / 403 otherwise), then 30 searches a minute per host
// (429 after that). Kept in memory, so it resets when the server restarts.
const SEARCH_LIMIT_PER_MINUTE = 30;
const eventSearches = new MemoryStore();
const eventSearchLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: SEARCH_LIMIT_PER_MINUTE,
  store: eventSearches,
  keyGenerator: (req) => String(req.user._id),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res, next) => next(new ApiError(429, "TOO_MANY_SEARCHES",
    `Too many searches. You can search ${SEARCH_LIMIT_PER_MINUTE} times a minute; try again shortly.`))
});
router.get("/search/event-providers", requireRole("host"), eventSearchLimiter, asyncHandler(search.searchEventProviders));

module.exports = router;
// Lets tests start each case with a clean count.
module.exports.eventSearches = eventSearches;
module.exports.SEARCH_LIMIT_PER_MINUTE = SEARCH_LIMIT_PER_MINUTE;
