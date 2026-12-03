// Vendor availability (#18). ALL availability logic lives here: the profile calendar, the
// capacity check, provider search, and later Module 3 quotations and bookings.
//
//   const { isAvailable, todayInDhaka } = require("../utils/availability");
//   if (!isAvailable(provider, "2026-12-20", "evening")) ...
//
// Days are "YYYY-MM-DD" strings in Bangladesh time (Asia/Dhaka, UTC+6, no daylight saving), the
// same format as Provider.blackoutDates. "Today" is always today in Dhaka, never the server's own
// time zone, so a day picked at 00:30 in Dhaka is not treated as yesterday on a UTC server.
//
// A day is busy when it is blacked out, or when the requested shift (or every shift) is switched off.
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// A real calendar day in YYYY-MM-DD form ("2026-02-30" is not).
function isValidDateString(value) {
  if (typeof value !== "string" || !DATE_PATTERN.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

// The Dhaka calendar day of a moment: 2026-12-04T19:30:00Z (01:30 on the 5th in Dhaka) -> "2026-12-05".
function dhakaDateOf(moment) {
  return new Date(new Date(moment).getTime() + DHAKA_OFFSET_MS).toISOString().slice(0, 10);
}

// Today in Dhaka.
function todayInDhaka(now = new Date()) {
  return dhakaDateOf(now);
}

// "2026-12-31" + 1 -> "2027-01-01"
function addDays(dateString, days) {
  const [y, m, d] = dateString.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

// Whole days from `from` to `to` ("2026-12-01" -> "2026-12-03" = 2).
function daysBetween(from, to) {
  const toUtc = (s) => Date.UTC(...s.split("-").map((n, i) => (i === 1 ? Number(n) - 1 : Number(n))));
  return Math.round((toUtc(to) - toUtc(from)) / DAY_MS);
}

const isPast = (date, now = new Date()) => date < todayInDhaka(now);

/**
 * Which shifts are open on a date, and why not if none are.
 * @returns {{ available: boolean, reason?: string, note?: string, availableShifts: string[] }}
 *   reason: DATE_BLACKED_OUT, SHIFT_UNAVAILABLE or NO_SHIFT_AVAILABLE. `note` is the vendor's
 *   private blackout reason: never send it to hosts (see publicDay).
 */
function dayAvailability(provider, date, shiftName) {
  const blackout = provider.blackoutDates.find((b) => b.date === date);
  // MODULE 3: when bookings exist, a confirmed booking for this provider on `date` (and shift)
  // must make it busy here too, e.g. { available: false, reason: "BOOKED" }. Add it in this one
  // place so the calendar, search and booking all agree. See the skipped test in provider.test.js.
  const openShifts = provider.shifts.filter((s) => s.isAvailable).map((s) => s.name);
  if (blackout) return { available: false, reason: "DATE_BLACKED_OUT", note: blackout.reason, availableShifts: [] };
  if (shiftName) {
    return openShifts.includes(shiftName)
      ? { available: true, availableShifts: [shiftName] }
      : { available: false, reason: "SHIFT_UNAVAILABLE", availableShifts: openShifts };
  }
  return openShifts.length
    ? { available: true, availableShifts: openShifts }
    : { available: false, reason: "NO_SHIFT_AVAILABLE", availableShifts: [] };
}

/**
 * Is the provider free on this day (and shift)? Past days, and invalid dates, are never available.
 * @param {object} provider  a Provider document (needs blackoutDates and shifts)
 * @param {string} date      "YYYY-MM-DD" in Dhaka time
 * @param {string} [shift]   "morning" | "afternoon" | "evening"; leave out for "any shift"
 * @returns {boolean}
 */
function isAvailable(provider, date, shift, { now = new Date() } = {}) {
  if (!isValidDateString(date) || isPast(date, now)) return false;
  return dayAvailability(provider, date, shift).available;
}

// What hosts may see of one day: free or busy and which shifts. No reasons.
function publicDay(date, day) {
  return { date, available: day.available, availableShifts: day.availableShifts };
}

module.exports = {
  isAvailable,
  dayAvailability,
  publicDay,
  isValidDateString,
  isPast,
  todayInDhaka,
  dhakaDateOf,
  addDays,
  daysBetween,
  DHAKA_OFFSET_MS
};
