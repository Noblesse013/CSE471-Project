const { createHash, randomBytes } = require("node:crypto");
const Collector = require("../models/Collector");
const Pickup = require("../models/Pickup");
const { notify } = require("../utils/notify");
const User = require("../models/User");
const { ApiError } = require("../utils/apiResponse");
const { hashPassword, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = require("../utils/password");
const { revokeUserSessions, startSession } = require("../middleware/session");
const mailer = require("../utils/mailer");
const { sendSetupLink } = require("../utils/collectorSetupEmail");

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const OBJECT_ID = /^[0-9a-fA-F]{24}$/;
const SETUP_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const SETUP_DAYS = 7;
const SETUP_MS = SETUP_DAYS * 24 * 60 * 60 * 1000;
// The login account exists before the collector chooses a password. No password can match this,
// so login stays impossible until the one-time setup link is completed.
const NO_PASSWORD = "!";
const COLLECTOR_DASHBOARD = "/dashboard/collector";
// At most one setup-link email per collector per minute (#140), so an inbox can't be flooded.
const EMAIL_GAP_MS = 60 * 1000;

const text = (value) => (typeof value === "string" ? value.trim() : "");
const hashToken = (token) => createHash("sha256").update(token).digest("hex");
const setupPath = (token) => `/collector/setup/${token}`;

function collectorView(collector) {
  return {
    _id: collector._id,
    name: collector.name,
    phone: collector.phone,
    email: collector.email,
    serviceArea: collector.serviceArea,
    vehicleType: collector.vehicleType,
    isActive: collector.isActive,
    availability: collector.availability,
    hasAccount: Boolean(collector.user),
    createdAt: collector.createdAt,
    updatedAt: collector.updatedAt
  };
}

function validateFields(body, { partial = false } = {}) {
  const problems = [];
  const fields = {};

  if (!partial || body.name !== undefined) {
    const name = text(body.name);
    if (name.length < 2 || name.length > 80) problems.push("Full name must be 2 to 80 characters.");
    else fields.name = name;
  }
  if (!partial || body.phone !== undefined) {
    const phone = text(body.phone);
    if (!phone) problems.push("Phone number is required.");
    else if (phone.length > 20) problems.push("Phone number must be at most 20 characters.");
    else fields.phone = phone;
  }
  if (!partial || body.email !== undefined) {
    const email = text(body.email).toLowerCase();
    if (!EMAIL_PATTERN.test(email) || email.length > 254) problems.push("Enter a valid email address.");
    else fields.email = email;
  }
  if (body.serviceArea !== undefined) {
    const serviceArea = text(body.serviceArea);
    if (serviceArea.length > 80) problems.push("Service area must be at most 80 characters.");
    else fields.serviceArea = serviceArea;
  }
  if (body.vehicleType !== undefined) {
    if (!Collector.VEHICLE_TYPES.includes(body.vehicleType)) {
      problems.push(`vehicleType must be one of: ${Collector.VEHICLE_TYPES.join(", ")}.`);
    } else {
      fields.vehicleType = body.vehicleType;
    }
  }
  if (body.availability !== undefined) {
    if (!Collector.AVAILABILITY.includes(body.availability)) {
      problems.push(`availability must be one of: ${Collector.AVAILABILITY.join(", ")}.`);
    } else {
      fields.availability = body.availability;
    }
  }
  if (body.isActive !== undefined && typeof body.isActive !== "boolean") {
    problems.push("isActive must be true or false.");
  }

  return { problems, fields };
}

async function findOwnedCollector(req) {
  const { id } = req.params;
  if (!OBJECT_ID.test(id)) throw new ApiError(404, "COLLECTOR_NOT_FOUND", "Collector not found.");
  const collector = await Collector.findOne({ _id: id, coordinator: req.user._id });
  if (!collector) throw new ApiError(404, "COLLECTOR_NOT_FOUND", "Collector not found.");
  return collector;
}

async function setCollectorActive(collector, active) {
  collector.isActive = active;
  if (!active) collector.availability = "off_duty";
  else if (collector.availability === "off_duty") collector.availability = "available";
  await collector.save();

  if (!collector.user) return;
  if (active) {
    await User.updateOne({ _id: collector.user }, { $set: { isActive: true } });
    return;
  }
  // Raise the version as well as deleting sessions, so an old cookie cannot come back if the
  // delete is missed. login() also refuses an inactive account.
  await User.updateOne({ _id: collector.user }, { $set: { isActive: false }, $inc: { sessionVersion: 1 } });
  await revokeUserSessions(collector.user);
}

// Assignment 03's admin list. Kept unchanged so its existing tests and admin screen still work.
async function listCollectors(req, res) {
  const { availability, eligible } = req.query;
  if (availability && !Collector.AVAILABILITY.includes(availability)) {
    throw new ApiError(400, "VALIDATION_ERROR", "Invalid availability.");
  }

  const filter = {};
  if (availability) filter.availability = availability;
  if (eligible === "true") {
    filter.isActive = true;
    filter.availability = "available";
  }

  const collectors = await Collector.find(filter);
  res.json({ success: true, count: collectors.length, data: collectors });
}

// GET /api/collectors/mine   (the logged-in coordinator's own collectors)
async function listMyCollectors(req, res) {
  const collectors = await Collector.find({ coordinator: req.user._id }).sort({ createdAt: -1 });
  res.json({ success: true, count: collectors.length, data: collectors.map(collectorView) });
}

// POST /api/collectors   body: { name, phone, email, serviceArea, vehicleType, availability }
async function createCollector(req, res) {
  const { problems, fields } = validateFields(req.body || {});
  if (problems.length) throw new ApiError(400, "VALIDATION_ERROR", problems.join(" "));

  if (await User.exists({ email: fields.email }) || await Collector.exists({ email: fields.email })) {
    throw new ApiError(409, "EMAIL_TAKEN", "An account or collector with this email already exists.");
  }

  let user;
  try {
    user = await User.create({
      name: fields.name,
      email: fields.email,
      passwordHash: NO_PASSWORD,
      role: "collector",
      status: "active",
      isActive: true
    });
  } catch (error) {
    if (error.code === 11000) throw new ApiError(409, "EMAIL_TAKEN", "An account or collector with this email already exists.");
    throw error;
  }

  const token = randomBytes(32).toString("base64url");
  let collector;
  try {
    collector = await Collector.create({
      ...fields,
      coordinator: req.user._id,
      user: user._id,
      setupTokenHash: hashToken(token),
      setupTokenExpiresAt: new Date(Date.now() + SETUP_MS)
    });
  } catch (error) {
    await User.deleteOne({ _id: user._id });
    if (error.code === 11000) throw new ApiError(409, "EMAIL_TAKEN", "An account or collector with this email already exists.");
    throw error;
  }

  // #140 Email the link to the address the coordinator entered. The collector is already saved,
  // so a mail failure only means the coordinator copies the link instead.
  const emailed = await sendSetupLink({
    collector,
    coordinatorName: req.user.name,
    setupPath: setupPath(token),
    days: SETUP_DAYS
  });
  if (emailed) await Collector.updateOne({ _id: collector._id }, { $set: { setupLinkEmailedAt: new Date() } });

  res.status(201).json({
    success: true,
    message: emailed
      ? `Collector added. We emailed the one-time setup link to ${collector.email}.`
      : "Collector added. Send them the one-time setup link so they can choose a password.",
    data: { collector: collectorView(collector), setupPath: setupPath(token), emailed }
  });
}

// #140 Claims the right to email this collector a setup link: at most once a minute. Returns the
// claim's time, or null when email is set up and a link was emailed less than a minute ago.
async function claimSetupEmail(collector) {
  const now = new Date();
  const claimed = await Collector.updateOne(
    {
      _id: collector._id,
      $or: [{ setupLinkEmailedAt: null }, { setupLinkEmailedAt: { $lte: new Date(now.getTime() - EMAIL_GAP_MS) } }]
    },
    { $set: { setupLinkEmailedAt: now } }
  );
  return claimed.modifiedCount ? now : null;
}

// PATCH /api/collectors/:id
async function updateCollector(req, res) {
  const collector = await findOwnedCollector(req);
  const body = req.body || {};

  if (body.email !== undefined && text(body.email).toLowerCase() !== collector.email) {
    throw new ApiError(400, "EMAIL_LOCKED", "A collector's login email cannot be changed here.");
  }

  const { problems, fields } = validateFields(body, { partial: true });
  if (problems.length) throw new ApiError(400, "VALIDATION_ERROR", problems.join(" "));

  collector.set(fields);
  if (typeof body.isActive === "boolean" && body.isActive !== collector.isActive) {
    await setCollectorActive(collector, body.isActive);
  } else {
    await collector.save();
  }

  // The login account shows the collector's name in the navbar and dashboard, so keep it in step.
  if (fields.name && collector.user) {
    await User.updateOne({ _id: collector.user }, { $set: { name: fields.name } });
  }

  res.json({ success: true, message: "Collector updated.", data: collectorView(collector) });
}

// POST /api/collectors/:id/deactivate
async function deactivateCollector(req, res) {
  const collector = await findOwnedCollector(req);
  await setCollectorActive(collector, false);
  res.json({ success: true, message: "Collector deactivated. They can no longer log in or be assigned.", data: collectorView(collector) });
}

// POST /api/collectors/:id/setup-link   (a replacement link if the first one was lost)
async function regenerateSetupLink(req, res) {
  const collector = await findOwnedCollector(req);
  if (!collector.isActive) throw new ApiError(409, "COLLECTOR_INACTIVE", "Reactivate this collector before creating a setup link.");
  if (!collector.user) throw new ApiError(409, "ACCOUNT_NOT_LINKED", "This collector has no login account.");

  // Checked before the new link is made, so a refused request leaves the emailed link working.
  let claimedAt = null;
  if (mailer.isConfigured()) {
    claimedAt = await claimSetupEmail(collector);
    if (!claimedAt) {
      throw new ApiError(429, "SETUP_LINK_TOO_SOON", "A setup link was emailed to this collector less than a minute ago. Wait a minute before making another.");
    }
  }

  const token = randomBytes(32).toString("base64url");
  collector.setupTokenHash = hashToken(token);
  collector.setupTokenExpiresAt = new Date(Date.now() + SETUP_MS);
  await collector.save();

  const emailed = await sendSetupLink({
    collector,
    coordinatorName: req.user.name,
    setupPath: setupPath(token),
    days: SETUP_DAYS,
    replacement: true
  });
  // Nothing went out, so this attempt shouldn't hold up the next one.
  if (claimedAt && !emailed) {
    await Collector.updateOne({ _id: collector._id, setupLinkEmailedAt: claimedAt }, { $unset: { setupLinkEmailedAt: 1 } });
  }

  res.json({
    success: true,
    message: emailed
      ? `New setup link emailed to ${collector.email}. The earlier link stops working.`
      : "New setup link created. The earlier link stops working.",
    data: { setupPath: setupPath(token), emailed }
  });
}

// GET /api/collectors/setup/:token   (public: does this one-time link still work?)
async function getSetup(req, res) {
  const { token } = req.params;
  if (!SETUP_TOKEN.test(token)) throw new ApiError(404, "SETUP_LINK_INVALID", "This setup link is invalid or has expired.");

  const collector = await Collector.findOne({
    setupTokenHash: hashToken(token),
    setupTokenExpiresAt: { $gt: new Date() }
  }).select("+setupTokenHash +setupTokenExpiresAt");
  if (!collector) throw new ApiError(404, "SETUP_LINK_INVALID", "This setup link is invalid or has expired.");
  if (!collector.isActive) throw new ApiError(409, "COLLECTOR_INACTIVE", "This collector account has been deactivated.");
  if (!collector.user) throw new ApiError(409, "ACCOUNT_NOT_LINKED", "This collector has no login account.");

  res.json({
    success: true,
    data: { name: collector.name, email: collector.email, expiresAt: collector.setupTokenExpiresAt }
  });
}

// POST /api/collectors/setup   body: { token, password, confirmPassword }
async function completeSetup(req, res) {
  const body = req.body || {};
  const token = text(body.token);
  const { password, confirmPassword } = body;

  if (!SETUP_TOKEN.test(token)) throw new ApiError(404, "SETUP_LINK_INVALID", "This setup link is invalid or has expired.");

  const problems = [];
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    problems.push(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  } else if (password.length > MAX_PASSWORD_LENGTH) {
    problems.push(`Password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
  }
  if (password !== confirmPassword) problems.push("Passwords do not match.");
  if (problems.length) throw new ApiError(400, "VALIDATION_ERROR", problems.join(" "));

  const collector = await Collector.findOne({
    setupTokenHash: hashToken(token),
    setupTokenExpiresAt: { $gt: new Date() },
    isActive: true
  }).select("+setupTokenHash +setupTokenExpiresAt");
  if (!collector) throw new ApiError(404, "SETUP_LINK_INVALID", "This setup link is invalid or has expired.");
  if (!collector.user) throw new ApiError(409, "ACCOUNT_NOT_LINKED", "This collector has no login account.");

  const passwordHash = await hashPassword(password);
  // Claim the token first, so two requests with the same link cannot both set a password.
  const claimed = await Collector.findOneAndUpdate(
    { _id: collector._id, setupTokenHash: hashToken(token), setupTokenExpiresAt: { $gt: new Date() }, isActive: true },
    { $unset: { setupTokenHash: "", setupTokenExpiresAt: "" } },
    { new: false }
  );
  if (!claimed) throw new ApiError(404, "SETUP_LINK_INVALID", "This setup link is invalid or has expired.");

  const user = await User.findByIdAndUpdate(
    collector.user,
    { $set: { passwordHash, isActive: true }, $inc: { sessionVersion: 1 } },
    { new: true }
  );
  if (!user) throw new ApiError(409, "ACCOUNT_NOT_LINKED", "This collector's login account is missing. Ask your coordinator for a new setup link.");

  await startSession(res, user);
  res.json({
    success: true,
    message: "Password set. You are logged in.",
    data: { user: user.toPublic(), redirectTo: COLLECTOR_DASHBOARD }
  });
}

// ---------- The logged-in collector's own profile and availability (#119) ----------

const AVAILABILITY_LABELS = { available: "Available", busy: "Busy", off_duty: "Off duty" };

async function findOwnCollector(req) {
  const collector = await Collector.findOne({ user: req.user._id });
  if (!collector || !collector.isActive) {
    throw new ApiError(404, "COLLECTOR_NOT_FOUND", "Collector account not found.");
  }
  return collector;
}

// Pickups the collector is still carrying out, so the dashboard can warn before going off duty.
const countActivePickups = (collector) =>
  Pickup.countDocuments({ collector: collector._id, status: { $in: Pickup.ACTIVE_STATUSES } });

// GET /api/collectors/me -> { collector, activePickups }
async function getMyCollector(req, res) {
  const collector = await findOwnCollector(req);
  res.json({ success: true, data: { collector: collectorView(collector), activePickups: await countActivePickups(collector) } });
}

// PATCH /api/collectors/me/availability   body: { availability: "available" | "busy" | "off_duty" }
// The collector sets their own working state. Only "available" collectors can be assigned new
// pickups; pickups they already have are kept. Their coordinator is told about the change.
async function setMyAvailability(req, res) {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : {};
  const unknown = Object.keys(body).filter((key) => key !== "availability");
  if (unknown.length) throw new ApiError(400, "VALIDATION_ERROR", `Unknown field: ${unknown.join(", ")}.`);
  const { availability } = body;
  if (!Collector.AVAILABILITY.includes(availability)) {
    throw new ApiError(400, "VALIDATION_ERROR", `availability must be one of: ${Collector.AVAILABILITY.join(", ")}.`);
  }

  const collector = await findOwnCollector(req);
  const changed = collector.availability !== availability;
  collector.availability = availability;
  await collector.save();

  const activePickups = await countActivePickups(collector);
  if (changed && collector.coordinator) {
    const still = activePickups > 0 && availability !== "available"
      ? ` They still have ${activePickups} active ${activePickups === 1 ? "pickup" : "pickups"}.`
      : "";
    await notify(collector.coordinator, `${collector.name} is now ${AVAILABILITY_LABELS[availability].toLowerCase()}.${still}`);
  }

  res.json({
    success: true,
    message: `You are now ${AVAILABILITY_LABELS[availability].toLowerCase()}.`,
    data: { collector: collectorView(collector), activePickups }
  });
}

module.exports = {
  getMyCollector,
  setMyAvailability,
  listCollectors,
  listMyCollectors,
  createCollector,
  updateCollector,
  deactivateCollector,
  regenerateSetupLink,
  getSetup,
  completeSetup,
  collectorView
};
