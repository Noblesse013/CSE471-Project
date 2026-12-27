// The logged-in person's own profile (/profile on the site). Mounted at /api/account; every route
// needs a login. Role, email, status and the account id are not changeable here.
const User = require("../models/User");
const { ApiError } = require("../utils/apiResponse");
const { hashPassword, verifyPassword, MIN_PASSWORD_LENGTH, MAX_PASSWORD_LENGTH } = require("../utils/password");
const { startSession, revokeUserSessions } = require("../middleware/session");
const { normalizeUsername, usernameProblem, normalizePhone } = require("../utils/accounts");
const { uploadFile, deleteFile, IMAGE_TYPES } = require("../utils/upload");

const EDITABLE = ["name", "username", "phone"];
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

const invalid = (message) => new ApiError(400, "VALIDATION_ERROR", message);
const usernameTaken = () => new ApiError(409, "USERNAME_TAKEN", "That username is taken. Try another.");

const sendUser = async (res, user, message) => {
  await User.ensureReadableIds(user);
  res.json({ success: true, ...(message ? { message } : {}), data: { user: user.toPublic() } });
};

// Is this username free for the logged-in person? (Their own current one counts as free.)
async function isFree(username, user) {
  const other = await User.exists({ username, _id: { $ne: user._id } });
  return !other;
}

// GET /api/account/username?username=demo.host  ->  { username, available, problem }
// For the live check while typing. A bad one says why, without looking it up.
async function checkUsername(req, res) {
  const username = normalizeUsername(req.query.username);
  const problem = usernameProblem(username);
  const available = !problem && (await isFree(username, req.user));
  res.json({ success: true, data: { username, available, problem: problem || (available ? null : "That username is taken. Try another.") } });
}

// PATCH /api/account  { name?, username?, phone? }
async function updateAccount(req, res) {
  const body = req.body && typeof req.body === "object" && !Array.isArray(req.body) ? req.body : null;
  if (!body) throw invalid("Send the fields to change.");
  const unknown = Object.keys(body).filter((key) => !EDITABLE.includes(key));
  if (unknown.length) throw invalid(`These can't be changed here: ${unknown.join(", ")}.`);
  if (!Object.keys(body).length) throw invalid("Send at least one of: name, username, phone.");

  const user = req.user;
  if (body.name !== undefined) {
    const name = typeof body.name === "string" ? body.name.trim().replace(/\s+/g, " ") : "";
    if (name.length < 2 || name.length > 80) throw invalid("Full name must be 2 to 80 characters.");
    user.name = name;
  }
  if (body.username !== undefined) {
    const username = normalizeUsername(body.username);
    const problem = usernameProblem(username);
    if (problem) throw invalid(problem);
    if (!(await isFree(username, user))) throw usernameTaken();
    user.username = username;
  }
  if (body.phone !== undefined) {
    const phone = normalizePhone(body.phone);
    if (phone === null) throw invalid("Enter a phone number like 01712-345678, or +44 20 7946 0958 with the country code.");
    user.phone = phone;
  }
  try {
    await user.save();
  } catch (error) {
    if (error && error.code === 11000 && error.keyPattern && error.keyPattern.username) throw usernameTaken();
    throw error;
  }
  await sendUser(res, user, "Profile saved.");
}

// POST /api/account/password  { currentPassword, newPassword, confirmPassword }
// Every other session of this account ends (other phones and browsers are logged out); this
// browser gets a fresh session, so the person stays logged in here.
async function changePassword(req, res) {
  const { currentPassword, newPassword, confirmPassword } = req.body || {};
  if (typeof currentPassword !== "string" || !currentPassword) throw invalid("Enter your current password.");
  if (typeof newPassword !== "string" || newPassword.length < MIN_PASSWORD_LENGTH) {
    throw invalid(`The new password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
  }
  if (newPassword.length > MAX_PASSWORD_LENGTH) throw invalid(`The new password must be at most ${MAX_PASSWORD_LENGTH} characters.`);
  if (newPassword !== confirmPassword) throw invalid("The new passwords do not match.");

  const user = await User.findById(req.user._id).select("+passwordHash");
  const valid = currentPassword.length <= MAX_PASSWORD_LENGTH && (await verifyPassword(currentPassword, user.passwordHash));
  if (!valid) throw new ApiError(400, "WRONG_PASSWORD", "Your current password is not right.");
  if (await verifyPassword(newPassword, user.passwordHash)) throw invalid("Choose a password different from your current one.");

  user.passwordHash = await hashPassword(newPassword);
  user.sessionVersion = (user.sessionVersion || 0) + 1;
  await user.save();
  await revokeUserSessions(user._id);
  await startSession(res, user);
  await sendUser(res, user, "Password changed. Other devices have been logged out.");
}

// POST /api/account/photo  (multipart, field "photo": JPG, PNG or WebP, up to 2 MB)
async function uploadPhoto(req, res) {
  const user = req.user;
  const { url, publicId } = await uploadFile(req.file, { folder: `utshob/avatars/${user._id}`, allowedTypes: IMAGE_TYPES, maxBytes: MAX_AVATAR_BYTES });
  const old = user.avatar && user.avatar.publicId;
  user.avatar = { url, publicId };
  await user.save();
  if (old) await deleteFile(old).catch(() => {}); // the new one is saved either way
  await sendUser(res, user, "Photo updated.");
}

// DELETE /api/account/photo  ->  back to initials
async function removePhoto(req, res) {
  const user = req.user;
  const old = user.avatar && user.avatar.publicId;
  user.avatar = { url: null, publicId: null };
  await user.save();
  if (old) await deleteFile(old).catch(() => {});
  await sendUser(res, user, "Photo removed.");
}

module.exports = { checkUsername, updateAccount, changePassword, uploadPhoto, removePhoto, MAX_AVATAR_BYTES };
