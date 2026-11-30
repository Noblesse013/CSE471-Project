const { ApiError } = require("../utils/apiResponse");

// For /api routes. Uses req.user, which middleware/session.js (loadUser) sets on every request.
// Page routes that should redirect to the login page are part of the access-control task in #8.

function requireLogin(req, res, next) {
  if (!req.user) return next(new ApiError(401, "AUTH_REQUIRED", "Log in to continue."));
  next();
}

// requireRole("host") or requireRole("vendor", "admin"). Includes the login check.
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(new ApiError(401, "AUTH_REQUIRED", "Log in to continue."));
    if (!roles.includes(req.user.role)) {
      return next(new ApiError(403, "FORBIDDEN", `Only these accounts can do this: ${roles.join(", ")}.`));
    }
    next();
  };
}

module.exports = { requireLogin, requireRole };
