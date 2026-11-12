const express = require("express");
const { showHome } = require("../controllers/homeController");
const userRoutes = require("./userRoutes");
const apiRoutes = require("./api");

const router = express.Router();

router.get("/", showHome);
router.use("/users", userRoutes);
router.use("/api", apiRoutes);

module.exports = router;
