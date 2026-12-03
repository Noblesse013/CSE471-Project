// Who may use the vendor (provider) routes (#16). `req.user` is set from the login session (#8).
// - Writes: only the vendor who owns the profile (Provider.owner). Others get 403.
// - Reads: approved profiles are public. Unapproved ones are shown only to their owner and to
//   admins; everyone else gets 404, as if the profile did not exist.
// Approval itself is Provider.credential.status (decided in #35). A vendor can never change it here.
const mongoose = require("mongoose");
const Provider = require("../models/Provider");
const { ApiError } = require("../utils/apiResponse");
const { requireLogin, requireRole } = require("./requireAuth");

const notFound = () => new ApiError(404, "PROVIDER_NOT_FOUND", "Provider not found.");

function isOwner(user, provider) {
  return Boolean(user) && Boolean(provider.owner) && String(provider.owner) === String(user._id);
}

// The owner and admins see everything about a profile, including unapproved ones and documents.
function canSeeEverything(user, provider) {
  return Boolean(user) && (user.role === "admin" || isOwner(user, provider));
}

function isPublic(provider) {
  return provider.credential && provider.credential.status === "approved";
}

// Loads only the fields the checks need. 400 for a bad id, 404 when missing.
async function loadAccessInfo(id) {
  if (typeof id !== "string" || !/^[0-9a-fA-F]{24}$/.test(id) || !mongoose.isValidObjectId(id)) {
    throw new ApiError(400, "INVALID_ID", "Invalid provider id.");
  }
  const provider = await Provider.findById(id).select("owner credential.status").lean();
  if (!provider) throw notFound();
  return provider;
}

// For routes that change a profile: logged-in vendor (401/403 from requireRole) who owns :id (else 403).
const requireProviderOwner = [
  requireRole("vendor"),
  async (req, res, next) => {
    try {
      const provider = await loadAccessInfo(req.params.id);
      if (!isOwner(req.user, provider)) {
        return next(new ApiError(403, "NOT_PROVIDER_OWNER", "Only the owner of this profile can change it."));
      }
      next();
    } catch (error) {
      next(error);
    }
  }
];

// For private things such as credential files (#19): the owner vendor or an admin only.
// Not logged in -> 401; anyone else (another vendor, a host...) -> 403.
const requireProviderOwnerOrAdmin = [
  requireLogin,
  async (req, res, next) => {
    try {
      const provider = await loadAccessInfo(req.params.id);
      if (!canSeeEverything(req.user, provider)) {
        return next(new ApiError(403, "NOT_PROVIDER_OWNER", "Only the owner of this profile and admins can open this."));
      }
      next();
    } catch (error) {
      next(error);
    }
  }
];

// For routes that read a profile: anyone for approved ones, otherwise only the owner and admins.
async function requireVisibleProvider(req, res, next) {
  try {
    const provider = await loadAccessInfo(req.params.id);
    if (!isPublic(provider) && !canSeeEverything(req.user, provider)) return next(notFound());
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { isOwner, canSeeEverything, isPublic, requireProviderOwner, requireProviderOwnerOrAdmin, requireVisibleProvider };
