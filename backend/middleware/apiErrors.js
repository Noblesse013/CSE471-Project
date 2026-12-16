const { ApiError, sendError } = require("../utils/apiResponse");

// Unknown /api route -> JSON 404
function apiNotFound(req, res) {
  sendError(res, 404, "ROUTE_NOT_FOUND", `No API endpoint matches ${req.method} ${req.originalUrl}.`);
}

// Every error thrown in an /api controller ends up here and is returned as JSON.
function apiErrorHandler(error, req, res, next) {
  if (error instanceof ApiError) return sendError(res, error.status, error.code, error.message, error.details);
  if (error.type === "entity.parse.failed") return sendError(res, 400, "MALFORMED_JSON", "Request body is not valid JSON.");
  // A malformed MongoDB id (e.g. /api/pickups/abc) -> 400 instead of a crash.
  if (error.name === "CastError" && error.kind === "ObjectId") return sendError(res, 400, "INVALID_ID", "Invalid id.");
  if (error.name === "ValidationError" || error.name === "CastError") {
    return sendError(res, 400, "VALIDATION_ERROR", error.message);
  }

  console.error(error);
  sendError(res, 500, "INTERNAL_ERROR", "Something went wrong on the server.");
}

module.exports = { apiNotFound, apiErrorHandler };
