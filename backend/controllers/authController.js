const User = require("../models/User");
const { PUBLIC_ROLES, COORDINATOR_TYPES } = require("../models/User");
const { ApiError } = require("../utils/apiResponse");
const { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = require("../utils/password");
const { startSession, revokeSession, endSession } = require("../middleware/session");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Where each role lands after logging in. The dashboard pages themselves are built in other issues.
const DASHBOARDS = {
  host: "/dashboard/host",
  vendor: "/dashboard/vendor",
  donor: "/dashboard/donor",
  coordinator: "/dashboard/coordinator",
  collector: "/dashboard/collector",
  admin: "/dashboard/admin"
};

// Compared against when the email is unknown, so a wrong email takes as long as a wrong password.
const dummyHash = hashPassword("not-a-real-password");

const text = (value) => (typeof value === "string" ? value.trim() : "");

function validateRegistration(body) {
  const name = text(body.name);
  const email = text(body.email).toLowerCase();
  const { password, confirmPassword, role, coordinatorType } = body;
  const problems = [];

  if (name.length < 2 || name.length > 80) problems.push("Full name must be 2 to 80 characters.");
  if (!EMAIL_PATTERN.test(email) || email.length > 254) problems.push("Enter a valid email address.");
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    problems.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  } else if (password.length > MAX_PASSWORD_LENGTH) {
    problems.push(`Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  if (password !== confirmPassword) problems.push("Passwords do not match.");
  if (!PUBLIC_ROLES.includes(role)) problems.push(`Role must be one of: ${PUBLIC_ROLES.join(", ")}.`);
  if (role === "coordinator" && !COORDINATOR_TYPES.includes(coordinatorType)) {
    problems.push(`Coordinators must choose a coordinatorType: ${COORDINATOR_TYPES.join(" or ")}.`);
  } else if (role !== "coordinator" && coordinatorType !== undefined && coordinatorType !== null) {
    problems.push("coordinatorType is only for coordinators.");
  }

  if (problems.length) throw new ApiError(400, "VALIDATION_ERROR", problems.join(" "));
  return { name, email, password, role, coordinatorType: role === "coordinator" ? coordinatorType : null };
}

async function sendUser(res, status, user) {
  await User.ensureReadableIds(user); // accounts made before profiles existed
  res.status(status).json({ success: true, data: { user: user.toPublic(), redirectTo: DASHBOARDS[user.role] } });
}

// POST /api/auth/register  { name, email, password, confirmPassword, role, coordinatorType }
async function register(req, res) {
  const { name, email, password, role, coordinatorType } = validateRegistration(req.body || {});

  if (await User.exists({ email })) throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.");
  let user;
  const passwordHash = await hashPassword(password);
  // A clash on the new account id or starting username (two sign-ups at once) just tries again.
  for (let attempt = 0; !user; attempt += 1) try {
    user = await User.create({ name, email, role, coordinatorType, passwordHash });
  } catch (error) {
    const key = (error && error.keyPattern) || {};
    if (error.code === 11000 && (key.accountId || key.username) && attempt < 4) continue;
    // Two sign-ups with the same email at the same moment: the unique index stops the second one.
    if (error.code === 11000) throw new ApiError(409, "EMAIL_TAKEN", "An account with this email already exists.");
    throw error;
  }

  await startSession(res, user);
  await sendUser(res, 201, user);
}

// POST /api/auth/login  { email, password }
async function login(req, res) {
  const email = text(req.body && req.body.email).toLowerCase();
  const password = req.body && req.body.password;
  if (!email || typeof password !== "string" || !password) {
    throw new ApiError(400, "VALIDATION_ERROR", "Email and password are required.");
  }

  const user = password.length <= MAX_PASSWORD_LENGTH
    ? await User.findOne({ email }).select("+passwordHash")
    : null;
  const valid = await verifyPassword(password.slice(0, MAX_PASSWORD_LENGTH), user ? user.passwordHash : await dummyHash);
  if (!user || !valid) throw new ApiError(401, "INVALID_CREDENTIALS", "Incorrect email or password.");
  // A deactivated collector must not be able to log in, even with the right password (#82).
  if (user.isActive === false) {
    throw new ApiError(403, "ACCOUNT_DISABLED", "This account has been deactivated. Ask your coordinator or an admin to reactivate it.");
  }

  // Replace any session the browser already had.
  await revokeSession(req);
  await startSession(res, user);
  await sendUser(res, 200, user);
}

// POST /api/auth/logout
async function logout(req, res) {
  await endSession(req, res);
  res.json({ success: true, data: { redirectTo: "/" } });
}

// GET /api/auth/me
async function me(req, res) {
  if (!req.user) throw new ApiError(401, "AUTH_REQUIRED", "You are not logged in.");
  await User.ensureReadableIds(req.user);
  res.json({ success: true, data: { user: req.user.toPublic() } });
}

module.exports = { register, login, logout, me, DASHBOARDS };
