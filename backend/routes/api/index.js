const express = require("express");
const pickupCoordinationRoutes = require("./pickupCoordinationRoutes");
const deliveryRoutes = require("./deliveryRoutes");

const router = express.Router();

router.use(pickupCoordinationRoutes);
router.use("/deliveries", deliveryRoutes);

module.exports = router;
