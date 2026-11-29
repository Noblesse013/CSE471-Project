const express = require("express");
const pickupCoordinationRoutes = require("./pickupCoordinationRoutes");
const deliveryRoutes = require("./deliveryRoutes");
const providerRoutes = require("./providerRoutes");
const eventRoutes = require("./eventRoutes");
const foodListingRoutes = require("./foodListingRoutes");

const router = express.Router();

router.use(pickupCoordinationRoutes);
router.use("/deliveries", deliveryRoutes);
router.use(providerRoutes); // /providers, /admin/credentials, /locations, /search
router.use("/events", eventRoutes);
router.use("/food-listings", foodListingRoutes);

module.exports = router;
