const { createHash, timingSafeEqual } = require("node:crypto");
const { ApiError } = require("../utils/apiResponse");

// AUTH_PRINCIPALS is a server-managed JSON array of { tokenHash, id, role, expiresAt }.
// Tokens are opaque random secrets; only their SHA-256 hashes are stored here.
// Missing/malformed configuration fails closed. No request field supplies identity or role.
function authenticate(req, res, next) {
  let principals;
  try {
    principals = JSON.parse(process.env.AUTH_PRINCIPALS || "[]");
    if (!Array.isArray(principals) || principals.some((p) =>
      !p || !/^[a-f0-9]{64}$/.test(p.tokenHash) ||
      typeof p.id !== "string" || !p.id.trim() || p.id.length > 100 ||
      !["admin", "provider"].includes(p.role) ||
      typeof p.expiresAt !== "string" || !Number.isFinite(Date.parse(p.expiresAt))
    ) || new Set(principals.map((p) => p.tokenHash)).size !== principals.length) throw new Error("Invalid configuration");
  } catch {
    return next(new ApiError(503, "AUTH_UNAVAILABLE", "Authentication is not configured correctly."));
  }
  const match = /^Bearer ([A-Za-z0-9_-]{43,})$/.exec(req.get("authorization") || "");
  const digest = createHash("sha256").update(match ? match[1] : "").digest();
  const principal = principals.find((p) => timingSafeEqual(digest, Buffer.from(p.tokenHash, "hex")));
  if (!match || !principal || Date.parse(principal.expiresAt) <= Date.now()) {
    return next(new ApiError(401, "AUTH_REQUIRED", "A valid bearer token is required."));
  }
  req.principal = Object.freeze({ id: principal.id, role: principal.role });
  next();
}

module.exports = { authenticate };
