const express = require("express");
const pickupCoordinationRoutes = require("./pickupCoordinationRoutes");
const deliveryRoutes = require("./deliveryRoutes");
const providerRoutes = require("./providerRoutes");
const eventRoutes = require("./eventRoutes");
const authRoutes = require("./authRoutes");
const foodListingRoutes = require("./foodListingRoutes");
const { listDietaryTags } = require("../../controllers/dietaryTagController");

const router = express.Router();

router.use("/auth", authRoutes);
router.use(pickupCoordinationRoutes);
router.use("/deliveries", deliveryRoutes);
router.use(providerRoutes); // /providers, /admin/credentials, /locations, /search
router.use("/events", eventRoutes);
router.use("/food-listings", foodListingRoutes);
router.get("/dietary-tags", listDietaryTags); // the shared diet list, no login needed (#11)

module.exports = router;
