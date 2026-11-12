const Collector = require("../models/Collector");
const { ApiError } = require("../utils/apiResponse");

// API 3 - GET /api/collectors?eligible=true
async function listCollectors(req, res) {
  const { availability, eligible } = req.query;
  if (availability && !Collector.AVAILABILITY.includes(availability)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid availability.");
  }

  const filter = {};
  if (availability) filter.availability = availability;
  if (eligible === "true") {
    filter.isActive = true;
    filter.availability = "available";
  }

  const collectors = await Collector.find(filter);
  res.json({ success: true, count: collectors.length, data: collectors });
}

module.exports = { listCollectors };
