// Who may use the vendor (provider) routes (#16). `req.user` is set from the login session (#8).
// - Writes: only the vendor who owns the profile (Provider.owner). Others get 403.
// - Reads: bookable profiles (isBookable, #21) are public. Others are shown only to their owner
//   and to admins; everyone else gets 404, as if the profile did not exist.
// Approval itself is Provider.credential.status (decided in #20). A vendor can never change it here.
const mongoose = require("mongoose");
const Provider = require("../models/Provider");
const User = require("../models/User");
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

// ================= Bookable vendors (#21) =================
// The ONE rule for "can hosts find and book this vendor?". Every place a host or visitor sees a
// vendor uses it: the list, the profile, packages, capacity, availability and the search.
// Module 3 (bookings) must call it too before accepting a booking:
//
//   const provider = await Provider.findById(id).populate("owner", "status");
//   if (!isBookable(provider)) throw new ApiError(409, "VENDOR_NOT_BOOKABLE", "...");
//
// `owner` is the owner's User (at least { status }). It defaults to provider.owner, so a provider
// with a populated owner works on its own. An unknown owner (a bare id, or none) is never bookable.
function isBookable(provider, owner = provider && provider.owner) {
  return (
    Boolean(provider) &&
    Boolean(provider.credential) &&
    provider.credential.status === "approved" &&
    provider.isActive === true &&
    Boolean(owner) &&
    owner.status === "active"
  );
}

// The part of isBookable() the database can check, to narrow queries before filterBookable().
const BOOKABLE_FILTER = Object.freeze({ "credential.status": "approved", isActive: true });

// Keeps only the bookable providers, in the same order. Reads the owners' statuses in one query,
// fresh on every call: nothing is cached, so a revoked vendor disappears at once.
async function filterBookable(providers) {
  const candidates = providers.filter((p) => isBookable(p, { status: "active" }));
  if (!candidates.length) return [];
  const owners = await User.find({ _id: { $in: candidates.map((p) => p.owner) } }).select("status").lean();
  const byId = new Map(owners.map((u) => [String(u._id), u]));
  return candidates.filter((p) => isBookable(p, byId.get(String(p.owner))));
}

// Loads only the fields the checks need. 400 for a bad id, 404 when missing.
async function loadAccessInfo(id) {
  if (typeof id !== "string" || !/^[0-9a-fA-F]{24}$/.test(id) || !mongoose.isValidObjectId(id)) {
    throw new ApiError(400, "INVALID_ID", "Invalid provider id.");
  }
  const provider = await Provider.findById(id).select("owner credential.status isActive").lean();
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

// For routes that read a profile: anyone for bookable ones (#21), otherwise only the owner and admins.
async function requireVisibleProvider(req, res, next) {
  try {
    const provider = await loadAccessInfo(req.params.id);
    if (canSeeEverything(req.user, provider)) return next();
    const owner = await User.findById(provider.owner).select("status").lean();
    if (!isBookable(provider, owner)) return next(notFound());
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = {
  isOwner,
  canSeeEverything,
  isBookable,
  BOOKABLE_FILTER,
  filterBookable,
  requireProviderOwner,
  requireProviderOwnerOrAdmin,
  requireVisibleProvider
};
