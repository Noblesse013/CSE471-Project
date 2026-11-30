const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const listings = require("../../controllers/foodListingController");
const { requireSignedIn, requireFoodPoster } = require("../../middleware/foodAccess");

// Mounted at /api/food-listings  (#24 Post surplus food)
const router = express.Router();

router.post("/", requireFoodPoster, asyncHandler(listings.createListing));
router.get("/mine", requireFoodPoster, asyncHandler(listings.listMyListings));
router.get("/:id", requireSignedIn, asyncHandler(listings.getListing));
router.patch("/:id", requireFoodPoster, asyncHandler(listings.updateListing));
router.post("/:id/cancel", requireFoodPoster, asyncHandler(listings.cancelListing));

module.exports = router;
