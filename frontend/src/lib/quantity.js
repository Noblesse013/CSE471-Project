// How amounts read on screen: unit labels and "25 meal boxes". Re-exported by food.js.

// "meal_box" -> "meal box": the unit's label from the shared list when it's loaded.
export function unitLabel(unit, units) {
  const found = units && units.find((item) => item.unit === unit)
  return found ? found.label : unit
}

// Units that are counted (not weighed or measured) read as plurals: "25 meal boxes", "1 tray".
const COUNT_UNITS = ['piece', 'plate', 'bowl', 'packet', 'box', 'tray', 'meal_box']

// "12 kg", "30 meal boxes", "1 meal box".
export function formatQuantity(quantity, unit, units) {
  const label = unitLabel(unit, units)
  if (!COUNT_UNITS.includes(unit) || Number(quantity) === 1) return `${quantity} ${label}`
  return `${quantity} ${/(x|s|sh|ch)$/.test(label) ? `${label}es` : `${label}s`}`
}
