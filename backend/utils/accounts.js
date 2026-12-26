// What identifies a person to other people (the database _id stays the real id):
//   accountId  UT-7F3K9Q    set once by the server, never changed; for support and look-ups
//   username   demo.host    unique, chosen by the person (a starting one comes from their email)
const crypto = require("crypto");
const { REFERENCE_LETTERS } = require("./slugs");

const USERNAME_MIN = 3;
const USERNAME_MAX = 30;
const ACCOUNT_ID = /^UT-[2-9A-Z]{6}$/;
// Names people could mistake for the site or its staff, or that the site's addresses use.
const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "root", "system", "support", "help", "helpdesk", "utshob", "staff", "moderator", "official",
  "api", "me", "profile", "settings", "account", "login", "logout", "register", "null", "undefined", "anonymous"
]);

function accountIdCode() {
  let code = "";
  for (const byte of crypto.randomBytes(6)) code += REFERENCE_LETTERS[byte % REFERENCE_LETTERS.length];
  return `UT-${code}`;
}

const readAccountId = (value) => (typeof value === "string" && ACCOUNT_ID.test(value.trim().toUpperCase()) ? value.trim().toUpperCase() : null);

// "@Demo.Host " -> "demo.host"
const normalizeUsername = (value) => (typeof value === "string" ? value.trim().replace(/^@/, "").toLowerCase() : "");

// Why a username can't be used, or null when it can. Letters a–z, numbers, dots and underscores;
// it starts and ends with a letter or number, and has no two dots or underscores in a row.
function usernameProblem(username) {
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) return `A username is ${USERNAME_MIN} to ${USERNAME_MAX} characters.`;
  if (!/^[a-z0-9._]+$/.test(username)) return "Use only English letters, numbers, dots (.) and underscores (_).";
  if (!/^[a-z0-9].*[a-z0-9]$/.test(username)) return "Start and end with a letter or a number.";
  if (/[._]{2}/.test(username)) return "No two dots or underscores in a row.";
  if (/^\d+$/.test(username)) return "Use at least one letter.";
  if (RESERVED_USERNAMES.has(username)) return "That username is reserved. Try another.";
  return null;
}

// The username someone starts with: their email's name part ("event.host@…" -> "event.host"),
// made to fit the rules. The caller adds a number if it is taken.
function usernameBase(email, name) {
  const clean = (text) => String(text || "")
    .normalize("NFKD").replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9._]+/g, ".")
    .replace(/[._]{2,}/g, ".")
    .replace(/^[._]+|[._]+$/g, "")
    .slice(0, USERNAME_MAX - 4)
    .replace(/[._]+$/, "");
  let base = clean(String(email || "").split("@")[0]) || clean(name) || "member";
  if (base.length < USERNAME_MIN) base = `${base}.member`.replace(/^[._]+/, "");
  if (/^\d+$/.test(base)) base = `user${base}`.slice(0, USERNAME_MAX - 4);
  if (RESERVED_USERNAMES.has(base)) base = `${base}.user`;
  return base;
}

// The first of base, base2, base3… that is free (`taken` holds the ones in use).
function firstFreeUsername(base, taken) {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.has(`${base}${n}`)) return `${base}${n}`;
}

// A phone number as people type it -> "+8801712345678" style (digits, one leading +), or null when
// it isn't one. "" clears it. Bangladeshi numbers starting with 01 get +880.
function normalizePhone(value) {
  if (value === null || value === undefined) return "";
  if (typeof value !== "string") return null;
  const raw = value.trim();
  if (!raw) return "";
  if (!/^\+?[0-9 ()-]+$/.test(raw)) return null;
  let digits = raw.replace(/[^0-9]/g, "");
  const plus = raw.startsWith("+");
  if (!plus && /^01[3-9]\d{8}$/.test(digits)) digits = `880${digits.slice(1)}`;
  // Any other number needs its country code: "+44 20…", or "880…" for Bangladesh.
  else if (!plus && !/^8801[3-9]\d{8}$/.test(digits)) return null;
  if (digits.length < 7 || digits.length > 15) return null;
  return `+${digits}`;
}

module.exports = {
  USERNAME_MIN,
  USERNAME_MAX,
  RESERVED_USERNAMES,
  accountIdCode,
  readAccountId,
  normalizeUsername,
  usernameProblem,
  usernameBase,
  firstFreeUsername,
  normalizePhone
};
