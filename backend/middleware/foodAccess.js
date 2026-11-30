// Who may use the surplus food routes. `req.user` is set from the login session (#8, PR #31).
// #23 (role-based access) builds on these: e.g. a host may only post food from their own completed event.
const { ApiError } = require("../utils/apiResponse");

// Roles allowed to post surplus food (decided in #32 and #33: one role per user,
// and an action can allow several roles).
const FOOD_POSTER_ROLES = ["donor", "host"];

function requireSignedIn(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in first."));
  next();
}

function canPostFood(user) {
  return Boolean(user) && FOOD_POSTER_ROLES.includes(user.role);
}

function requireFoodPoster(req, res, next) {
  if (!req.user) return next(new ApiError(401, "LOGIN_REQUIRED", "Please log in first."));
  if (!canPostFood(req.user)) {
    return next(new ApiError(403, "NOT_ALLOWED", "Only food donors and event hosts can post surplus food."));
  }
  next();
}

module.exports = { FOOD_POSTER_ROLES, canPostFood, requireSignedIn, requireFoodPoster };
