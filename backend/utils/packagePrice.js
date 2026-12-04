// The ONE place that works out what a vendor package costs a host (#17). Provider search uses it
// now; quotations and bookings (Module 3) must use it too, so every page shows the same total.
//
//   const { packageTotal } = require("../utils/packagePrice");
//   packageTotal({ pricingType: "per_guest", price: 400 }, 200)  // 80000
//   packageTotal({ pricingType: "flat", price: 80000 }, 200)     // 80000
//
// Rules:
// - Money is always BDT in whole taka (integers), so there are no 0.1 + 0.2 rounding problems.
// - per_guest: price × guests. flat: price, whatever the guest count.
// - A booking must COPY the price and total when it is made. Never work out an old booking's
//   total again from the live package: the vendor may have changed the price since.

/**
 * @param {{ pricingType: "per_guest" | "flat", price: number }} pkg
 * @param {number} guests  whole number of guests, at least 1
 * @returns {number | null} the total in taka, or null if the input cannot be priced
 */
function packageTotal(pkg, guests) {
  if (!pkg || !Number.isSafeInteger(pkg.price) || pkg.price < 0) return null;
  if (pkg.pricingType === "flat") return pkg.price;
  if (pkg.pricingType !== "per_guest" || !Number.isSafeInteger(guests) || guests < 1) return null;
  const total = pkg.price * guests;
  return Number.isSafeInteger(total) ? total : null;
}

module.exports = { packageTotal };
