// Places are always saved as { address, lat, lon } (see the tracker, #30), so matching (#27) can
// measure the distance. Food posts use it for pickupLocation (#24), food requests for location (#26).
const mongoose = require("mongoose");
const { fail, withPrefix, isPlainObject, rejectUnknownFields, readString, readNumber } = require("./eventHelpers");

const locationSchema = new mongoose.Schema(
  {
    address: { type: String, required: true, trim: true, minlength: 5, maxlength: 300 },
    lat: { type: Number, required: true, min: -90, max: 90 },
    lon: { type: Number, required: true, min: -180, max: 180 }
  },
  { _id: false }
);

// Reads body[field] as { address, lat, lon }. Returns undefined when it wasn't sent and isn't required.
function readLocation(body, field, { required = false } = {}) {
  const value = body[field];
  if (value === undefined || value === null) {
    if (required) fail(`${field} is required: { address, lat, lon }.`);
    return undefined;
  }
  if (!isPlainObject(value)) fail(`${field} must be an object: { address, lat, lon }.`);
  return withPrefix(field, () => {
    rejectUnknownFields(value, ["address", "lat", "lon"]);
    return {
      address: readString(value, "address", { required: true, min: 5, max: 300 }),
      lat: readNumber(value, "lat", { required: true, min: -90, max: 90 }),
      lon: readNumber(value, "lon", { required: true, min: -180, max: 180 })
    };
  });
}

module.exports = { locationSchema, readLocation };
