// GET /api/food-units - the shared unit list from utils/units.js, for the React pages (#24, #26).
// No login needed: the pages show exactly the units the API accepts, instead of keeping a copy.
const { UNITS, CONTINUOUS_UNITS } = require("../utils/units");

const UNIT_LABELS = {
  kg: "kg",
  g: "g",
  litre: "litre",
  ml: "ml",
  piece: "piece",
  plate: "plate",
  bowl: "bowl",
  packet: "packet",
  box: "box",
  tray: "tray",
  meal_box: "meal box"
};

function listFoodUnits(req, res) {
  res.json({
    success: true,
    count: UNITS.length,
    data: UNITS.map((unit) => ({
      unit,
      label: UNIT_LABELS[unit] || unit,
      continuous: CONTINUOUS_UNITS.includes(unit)
    }))
  });
}

module.exports = { listFoodUnits };
