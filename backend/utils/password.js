const { scrypt, randomBytes, timingSafeEqual } = require("node:crypto");
const { promisify } = require("node:util");

const scryptAsync = promisify(scrypt);

const MIN_PASSWORD_LENGTH = 8;
// Upper bound so nobody can make the server hash a huge string.
const MAX_PASSWORD_LENGTH = 128;

const KEY_LENGTH = 64;
const COST = { N: 16384, r: 8, p: 1 };

// Stored as "scrypt$N$r$p$salt$hash" (salt and hash in base64), so the cost can be raised later
// without breaking existing passwords.
async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LENGTH, COST);
  return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64"), hash.toString("base64")].join("$");
}

async function verifyPassword(password, stored) {
  const parts = typeof stored === "string" ? stored.split("$") : [];
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, N, r, p, salt, expected] = parts;
  const expectedBuffer = Buffer.from(expected, "base64");
  if (expectedBuffer.length !== KEY_LENGTH) return false;
  const hash = await scryptAsync(password, Buffer.from(salt, "base64"), expectedBuffer.length, {
    N: Number(N), r: Number(r), p: Number(p)
  });
  return timingSafeEqual(hash, expectedBuffer);
}

module.exports = { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH };
