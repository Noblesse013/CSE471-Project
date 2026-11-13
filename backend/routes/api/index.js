const express = require("express");
const pickupCoordinationRoutes = require("./pickupCoordinationRoutes");
const deliveryRoutes = require("./deliveryRoutes");
const eventRoutes = require("./eventRoutes");

const router = express.Router();

router.use(pickupCoordinationRoutes);
router.use("/deliveries", deliveryRoutes);
router.use("/events", eventRoutes);

module.exports = router;
