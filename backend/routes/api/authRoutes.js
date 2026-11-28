const express = require("express");
const { rateLimit, MemoryStore } = require("express-rate-limit");
const { asyncHandler, ApiError } = require("../../utils/apiResponse");
const auth = require("../../controllers/authController");

// Mounted at /api/auth
const router = express.Router();

// Slows down password guessing: 10 failed logins per IP address in 15 minutes, then 429 until the
// window ends. Successful logins don't count. Kept in memory, so it resets when the server restarts.
const LOGIN_WINDOW_MINUTES = 15;
const loginAttempts = new MemoryStore();
const loginLimiter = rateLimit({
  windowMs: LOGIN_WINDOW_MINUTES * 60 * 1000,
  limit: 10,
  skipSuccessfulRequests: true,
  store: loginAttempts,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res, next) => next(new ApiError(429, "TOO_MANY_ATTEMPTS",
    `Too many failed login attempts. Try again in ${LOGIN_WINDOW_MINUTES} minutes.`))
});

router.post("/register", asyncHandler(auth.register));
router.post("/login", loginLimiter, asyncHandler(auth.login));
router.post("/logout", asyncHandler(auth.logout));
router.get("/me", asyncHandler(auth.me));

module.exports = router;
// Lets tests start each case with a clean count.
module.exports.loginAttempts = loginAttempts;
