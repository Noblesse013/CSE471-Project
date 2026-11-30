const { test } = require("node:test");
const assert = require("node:assert/strict");

const { listFoodUnits } = require("../controllers/foodUnitController");
const { UNITS, CONTINUOUS_UNITS } = require("../utils/units");

test("#24 GET /api/food-units returns the shared list, so the pages don't keep a copy", () => {
  let payload;
  listFoodUnits({}, { json: (body) => { payload = body; } });

  assert.equal(payload.success, true);
  assert.equal(payload.count, UNITS.length);
  assert.deepEqual(payload.data.map((item) => item.unit), UNITS);

  for (const item of payload.data) {
    assert.equal(typeof item.label, "string");
    assert.ok(item.label.length > 0);
    assert.equal(item.continuous, CONTINUOUS_UNITS.includes(item.unit));
  }

  assert.equal(payload.data.find((item) => item.unit === "meal_box").label, "meal box");
});
