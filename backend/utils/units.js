// The ONE list of food units for the whole app (decided in #34): event menus (#10, #11),
// surplus food posts and requests (#24, #26), matching (#27) and pickups. Import it, never copy it.
//
//   const { UNITS, CONTINUOUS_UNITS, CONVERSIONS, toBaseUnit } = require("../utils/units");
//
// Rules:
// - Only ADD new units at the end. Never rename or remove one: saved events, food posts and
//   pickups use them. tests/units.test.js fails if an existing unit changes. Tell the team when you add one.
// - Matching compares the SAME unit only. Convert with toBaseUnit() first, so 500 g matches 0.5 kg.
//   Count units (piece, plate, bowl, packet, box, tray, meal_box) only match themselves.

const UNITS = Object.freeze([
  "kg",
  "g",
  "litre",
  "ml",
  "piece",
  "plate",
  "bowl",
  "packet",
  "box",
  "tray",
  "meal_box"
]);

// Units that can have decimals (weighed or poured). The others are counted in whole numbers.
const CONTINUOUS_UNITS = Object.freeze(["kg", "g", "litre", "ml"]);

// Converted before quantities are compared.
const CONVERSIONS = Object.freeze({
  g: Object.freeze({ to: "kg", factor: 0.001 }),
  ml: Object.freeze({ to: "litre", factor: 0.001 })
});

// The quantity in the unit used for comparing: toBaseUnit(500, "g") -> { quantity: 0.5, unit: "kg" }.
// Units without a conversion come back unchanged. Returns null for an unknown unit or a non-number quantity.
function toBaseUnit(quantity, unit) {
  if (!UNITS.includes(unit) || typeof quantity !== "number" || !Number.isFinite(quantity)) return null;
  const conversion = CONVERSIONS[unit];
  if (!conversion) return { quantity, unit };
  // Rounded so 700 g becomes 0.7 kg, not 0.7000000000000001.
  return { quantity: Math.round(quantity * conversion.factor * 1e6) / 1e6, unit: conversion.to };
}

// An amount for messages and logs: "20 kg", "1 plate", "15 plates", "25 meal boxes".
function amountText(quantity, unit) {
  if (CONTINUOUS_UNITS.includes(unit)) return `${quantity} ${unit}`;
  const word = unit.replace("_", " ");
  if (quantity === 1) return `1 ${word}`;
  return `${quantity} ${/(x|ch|sh|s)$/.test(word) ? `${word}es` : `${word}s`}`;
}

module.exports = { UNITS, CONTINUOUS_UNITS, CONVERSIONS, toBaseUnit, amountText };
