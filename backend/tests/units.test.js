const { test, describe } = require("node:test");
const assert = require("node:assert/strict");

const { UNITS, CONTINUOUS_UNITS, CONVERSIONS, toBaseUnit } = require("../utils/units");
const Event = require("../models/Event");
const Pickup = require("../models/Pickup");
const { quantityFor } = require("../controllers/eventController");

// The units saved data may already use (the list agreed in #34). Adding new units at the end is fine;
// changing these breaks saved events, food posts and pickups. If this test fails, put the old unit back
// and add the new one at the end instead.
const SAVED_UNITS = ["kg", "g", "litre", "ml", "piece", "plate", "bowl", "packet", "box", "tray", "meal_box"];

describe("shared food unit list (utils/units.js)", () => {
  test("existing units are never renamed, removed or reordered (only add new ones at the end)", () => {
    assert.deepEqual(UNITS.slice(0, SAVED_UNITS.length), SAVED_UNITS);
  });

  test("keys are lowercase with underscores and appear once", () => {
    for (const unit of UNITS) assert.match(unit, /^[a-z]+(_[a-z]+)*$/);
    assert.equal(new Set(UNITS).size, UNITS.length);
  });

  test("decimal units and conversions only use units from the list", () => {
    assert.deepEqual([...CONTINUOUS_UNITS], ["kg", "g", "litre", "ml"]);
    for (const [from, { to, factor }] of Object.entries(CONVERSIONS)) {
      assert.ok(CONTINUOUS_UNITS.includes(from), `${from} is a decimal unit`);
      assert.ok(CONTINUOUS_UNITS.includes(to), `${to} is a decimal unit`);
      assert.equal(CONVERSIONS[to], undefined, `${to} is not converted again`);
      assert.ok(factor > 0);
    }
  });

  test("the lists can't be changed by code that imports them", () => {
    assert.throws(() => UNITS.push("bucket"));
    assert.throws(() => CONTINUOUS_UNITS.push("piece"));
    assert.throws(() => { "use strict"; CONVERSIONS.g.factor = 1; });
    assert.throws(() => { "use strict"; CONVERSIONS.kg = { to: "g", factor: 1000 }; });
  });

  test("every unit pickups already save is on the shared list, so they can switch to it safely", () => {
    for (const unit of Pickup.UNITS) assert.ok(UNITS.includes(unit), unit);
  });
});

describe("converting before comparing", () => {
  test("g and ml become kg and litre", () => {
    assert.deepEqual(toBaseUnit(500, "g"), { quantity: 0.5, unit: "kg" });
    assert.deepEqual(toBaseUnit(700, "g"), { quantity: 0.7, unit: "kg" });
    assert.deepEqual(toBaseUnit(250, "ml"), { quantity: 0.25, unit: "litre" });
  });

  test("other units come back unchanged", () => {
    assert.deepEqual(toBaseUnit(2, "kg"), { quantity: 2, unit: "kg" });
    assert.deepEqual(toBaseUnit(20, "plate"), { quantity: 20, unit: "plate" });
    assert.deepEqual(toBaseUnit(3, "tray"), { quantity: 3, unit: "tray" });
  });

  test("unknown units and non-numbers give null", () => {
    for (const [quantity, unit] of [[1, "bucket"], [1, "KG"], [1, undefined], ["5", "kg"], [NaN, "kg"], [Infinity, "g"]]) {
      assert.equal(toBaseUnit(quantity, unit), null, JSON.stringify([quantity, unit]));
    }
  });
});

describe("events use the shared list", () => {
  test("the menu accepts exactly the shared units", () => {
    assert.equal(Event.FOOD_UNITS, UNITS);
    assert.equal(Event.CONTINUOUS_UNITS, CONTINUOUS_UNITS);
    assert.deepEqual(Event.schema.path("menu").schema.path("unit").enumValues, [...UNITS]);
  });

  test("the portion limit follows the unit: 10 kg, 10 litres or 10 items per guest", () => {
    assert.equal(Event.maxPortionPerGuest("kg"), 10);
    assert.equal(Event.maxPortionPerGuest("piece"), 10);
    assert.equal(Event.maxPortionPerGuest("g"), 10000);
    assert.equal(Event.maxPortionPerGuest("ml"), 10000);

    const portionError = (portionPerGuest, unit) => {
      const error = new Event({ menu: [{ name: "Rice", portionPerGuest, unit }] }).validateSync();
      return Boolean(error && error.errors["menu.0.portionPerGuest"]);
    };
    assert.equal(portionError(250, "g"), false, "250 g per guest is fine");
    assert.equal(portionError(300, "ml"), false, "300 ml per guest is fine");
    assert.equal(portionError(0.4, "kg"), false);
    assert.equal(portionError(250, "kg"), true, "250 kg per guest is too much");
    assert.equal(portionError(11, "plate"), true);
    assert.equal(portionError(0, "g"), true);
  });

  test("g and ml are planned in tenths; boxes, trays and meal boxes in whole numbers", () => {
    assert.equal(quantityFor({ portionPerGuest: 250, unit: "g" }, 3), 750);
    assert.equal(quantityFor({ portionPerGuest: 0.15, unit: "ml" }, 3), 0.5);
    assert.equal(quantityFor({ portionPerGuest: 0.5, unit: "meal_box" }, 3), 2);
    assert.equal(quantityFor({ portionPerGuest: 0.3, unit: "tray" }, 4), 2);
  });
});
