// Places are { address, lat, lon } everywhere (backend/utils/location.js). Used with <LocationFields>.

// The same checks the backend makes on { address, lat, lon }. Returns { field: message }.
export function locationErrors(values) {
  const errors = {}
  const address = values.address.trim()
  if (address.length < 5 || address.length > 300) errors.address = 'Address must be 5 to 300 characters.'
  const lat = Number(values.lat)
  if (!values.lat.trim() || !Number.isFinite(lat) || lat < -90 || lat > 90) {
    errors.lat = 'Latitude must be a number from -90 to 90.'
  }
  const lon = Number(values.lon)
  if (!values.lon.trim() || !Number.isFinite(lon) || lon < -180 || lon > 180) {
    errors.lon = 'Longitude must be a number from -180 to 180.'
  }
  return errors
}
