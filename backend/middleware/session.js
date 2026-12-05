const { createHash, randomBytes } = require("node:crypto");
const Session = require("../models/Session");
const User = require("../models/User");

const COOKIE_NAME = "utshob_sid";
const SESSION_DAYS = 7;
const SESSION_MS = SESSION_DAYS * 24 * 60 * 60 * 1000;

const hashToken = (token) => createHash("sha256").update(token).digest("hex");

function readCookie(req, name) {
  const header = req.headers.cookie || "";
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index !== -1 && part.slice(0, index).trim() === name) return part.slice(index + 1).trim();
  }
  return undefined;
}

function cookieOptions() {
  return {
    httpOnly: true, // page scripts cannot read it
    sameSite: "lax", // not sent on cross-site POSTs
    secure: process.env.NODE_ENV === "production",
    path: "/"
  };
}

// Logs the user in: stores a new session and sends its token as a cookie.
// `user` must be the document whose password was just checked: the session takes its sessionVersion,
// so if the password was reset in the meantime, this session is already invalid.
async function startSession(res, user) {
  const token = randomBytes(32).toString("base64url");
  await Session.create({
    tokenHash: hashToken(token),
    user: user._id,
    version: user.sessionVersion || 0,
    expiresAt: new Date(Date.now() + SESSION_MS)
  });
  res.cookie(COOKIE_NAME, token, { ...cookieOptions(), maxAge: SESSION_MS });
}

// Deletes the session this request's cookie points to, so that token stops working.
async function revokeSession(req) {
  const token = readCookie(req, COOKIE_NAME);
  if (token) await Session.deleteOne({ tokenHash: hashToken(token) });
}

// Logs the user out: revokes the session and clears the cookie.
async function endSession(req, res) {
  await revokeSession(req);
  res.clearCookie(COOKIE_NAME, cookieOptions());
}

// Ends every session a user has, e.g. when a coordinator deactivates their collector (#82).
async function revokeUserSessions(userId) {
  await Session.deleteMany({ user: userId });
}

// Runs on every request. Sets req.user (and res.locals.currentUser for EJS views) when the
// session cookie is valid, otherwise leaves them null. It does not block anyone by itself.
async function loadUser(req, res, next) {
  req.user = null;
  res.locals.currentUser = null;
  try {
    const token = readCookie(req, COOKIE_NAME);
    if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return next();
    const session = await Session.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } });
    const user = session && await User.findById(session.user);
    // A password or role reset since this session started (sessionVersion raised), or a
    // deactivated collector account, ends it.
    if (user && user.isActive !== false && (session.version || 0) === (user.sessionVersion || 0)) {
      req.user = user;
      res.locals.currentUser = user.toPublic();
    }
    next();
  } catch (error) {
    next(error);
  }
}

module.exports = { loadUser, startSession, revokeSession, revokeUserSessions, endSession, COOKIE_NAME, SESSION_DAYS };
