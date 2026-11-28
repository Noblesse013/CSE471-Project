const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const auth = require("../../controllers/authController");

// Mounted at /api/auth
const router = express.Router();

router.post("/register", asyncHandler(auth.register));
router.post("/login", asyncHandler(auth.login));
router.post("/logout", asyncHandler(auth.logout));
router.get("/me", asyncHandler(auth.me));

module.exports = router;
