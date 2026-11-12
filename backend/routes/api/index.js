const express = require("express");
const pickupCoordinationRoutes = require("./pickupCoordinationRoutes");
const deliveryRoutes = require("./deliveryRoutes");
const providerRoutes = require("./providerRoutes");

const router = express.Router();

router.use(pickupCoordinationRoutes);
router.use("/deliveries", deliveryRoutes);
router.use(providerRoutes); // /providers, /admin/credentials, /locations, /search

module.exports = router;
