// An error with an HTTP status, e.g. throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.")
// `details` is optional data the page can use, e.g. { limit, plan } for PLAN_LIMIT_REACHED.
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

function sendError(res, status, code, message, details) {
  const error = details === undefined ? { code, message } : { code, message, details };
  return res.status(status).json({ success: false, error });
}

// Lets async controllers pass their errors to the error handler (Express 4 needs this).
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { ApiError, sendError, asyncHandler };
