// Who may use the surplus food routes. `req.user` is set from the login session (#8, PR #31).
// The rules are decided in #23: donors post food, hosts post leftovers from their own completed
// event, and only coordinators an admin approved may request food (#26 uses requireFoodRequester).
const { ApiError } = require("../utils/apiResponse");

// Roles allowed to post surplus food (one role per user, decided in #32 and #33).
const FOOD_POSTER_ROLES = ["donor", "host"];

function requireSignedIn(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in"));
  next();
}

function canPostFood(user) {
  return Boolean(user) && FOOD_POSTER_ROLES.includes(user.role);
}

// A coordinator counts as verified only when an admin approved them (status "active").
function canRequestFood(user) {
  return Boolean(user) && user.role === "coordinator" && user.status === "active";
}

function requireFoodPoster(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in"));
  if (!canPostFood(req.user)) {
    return next(new ApiError(403, "NOT_ALLOWED", "Only food donors and event hosts can post surplus food."));
  }
  next();
}

function requireFoodRequester(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in"));
  if (req.user.role !== "coordinator") {
    return next(new ApiError(403, "NOT_ALLOWED", "Only approved coordinators can request food."));
  }
  if (req.user.status !== "active") {
    const message = req.user.status === "rejected"
      ? "Your account wasn't approved. Please contact an admin."
      : "Your account is waiting for admin approval";
    return next(new ApiError(403, "ACCOUNT_NOT_APPROVED", message));
  }
  next();
}

// The collector routes (#82) have the same approval rule as food requests, with a message that
// fits managing collectors rather than requesting food.
function requireApprovedCoordinator(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in"));
  if (req.user.role !== "coordinator") {
    return next(new ApiError(403, "NOT_ALLOWED", "Only approved coordinators can manage collectors."));
  }
  if (req.user.status !== "active") {
    const message = req.user.status === "rejected"
      ? "Your account wasn't approved. Please contact an admin."
      : "Your account is waiting for admin approval";
    return next(new ApiError(403, "ACCOUNT_NOT_APPROVED", message));
  }
  next();
}

// Pickups (#83) are read by their coordinator or an admin. The controller then limits a
// coordinator to their own records.
function requirePickupAccess(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in"));
  if (req.user.role === "admin") return next();
  if (req.user.role !== "coordinator") {
    return next(new ApiError(403, "NOT_ALLOWED", "Only approved coordinators and admins can manage pickups."));
  }
  if (req.user.status !== "active") {
    const message = req.user.status === "rejected"
      ? "Your account wasn't approved. Please contact an admin."
      : "Your account is waiting for admin approval";
    return next(new ApiError(403, "ACCOUNT_NOT_APPROVED", message));
  }
  next();
}

function requirePickupStatusAccess(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in"));
  if (req.user.role === "collector") {
    if (req.user.status !== "active") {
      return next(new ApiError(403, "COLLECTOR_INACTIVE", "This collector account is inactive."));
    }
    return next();
  }
  return requirePickupAccess(req, res, next);
}

module.exports = {
  FOOD_POSTER_ROLES,
  canPostFood,
  canRequestFood,
  requireSignedIn,
  requireFoodPoster,
  requireFoodRequester,
  requireApprovedCoordinator,
  requirePickupAccess,
  requirePickupStatusAccess
};
