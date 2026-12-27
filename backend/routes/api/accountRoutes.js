const express = require("express");
const { rateLimit, MemoryStore } = require("express-rate-limit");
const { asyncHandler, ApiError } = require("../../utils/apiResponse");
const { requireLogin } = require("../../middleware/requireAuth");
const { receiveFile } = require("../../utils/upload");
const account = require("../../controllers/accountController");

// The logged-in person's own profile. Mounted at /api/account. See docs/AUTH_API_GUIDE.md.
const router = express.Router();
router.use(requireLogin);

// Slows down guessing the current password: 5 failed tries per account in 15 minutes.
const PASSWORD_WINDOW_MINUTES = 15;
const passwordLimiter = rateLimit({
  windowMs: PASSWORD_WINDOW_MINUTES * 60 * 1000,
  limit: 5,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => String(req.user._id),
  store: new MemoryStore(),
  standardHeaders: "draft-8",
  legacyHeaders: false,
  handler: (req, res, next) => next(new ApiError(429, "TOO_MANY_ATTEMPTS",
    `Too many wrong passwords. Try again in ${PASSWORD_WINDOW_MINUTES} minutes.`))
});

router.get("/username", asyncHandler(account.checkUsername));
router.patch("/", asyncHandler(account.updateAccount));
router.post("/password", passwordLimiter, asyncHandler(account.changePassword));
router.post("/photo", receiveFile("photo", { maxBytes: account.MAX_AVATAR_BYTES }), asyncHandler(account.uploadPhoto));
router.delete("/photo", asyncHandler(account.removePhoto));

module.exports = router;
