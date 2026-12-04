const express = require("express");
const { asyncHandler } = require("../../utils/apiResponse");
const listings = require("../../controllers/foodListingController");
const reservations = require("../../controllers/reservationController");
const { requireSignedIn, requireFoodPoster, requireFoodRequester } = require("../../middleware/foodAccess");

// Mounted at /api/food-listings  (#24 Post surplus food)
const router = express.Router();

router.post("/", requireFoodPoster, asyncHandler(listings.createListing));
router.get("/mine", requireFoodPoster, asyncHandler(listings.listMyListings));
router.get("/:id", requireSignedIn, asyncHandler(listings.getListing));
router.patch("/:id", requireFoodPoster, asyncHandler(listings.updateListing));
router.post("/:id/cancel", requireFoodPoster, asyncHandler(listings.cancelListing));
router.delete("/:id", requireFoodPoster, asyncHandler(listings.deleteListing));
// #28 Approved coordinators reserve food for one of their requests.
router.post("/:id/reserve", requireFoodRequester, asyncHandler(reservations.reserve));

module.exports = router;
