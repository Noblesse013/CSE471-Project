// An error with an HTTP status, e.g. throw new ApiError(404, "PICKUP_NOT_FOUND", "Pickup not found.")
class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

function sendError(res, status, code, message) {
  return res.status(status).json({ success: false, error: { code, message } });
}

// Lets async controllers pass their errors to the error handler (Express 4 needs this).
function asyncHandler(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

module.exports = { ApiError, sendError, asyncHandler };
