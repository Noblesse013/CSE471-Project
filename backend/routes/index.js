const express = require("express");
const { showHome } = require("../controllers/homeController");
const apiRoutes = require("./api");

const router = express.Router();

router.get("/", showHome);
router.use("/api", apiRoutes);

module.exports = router;
