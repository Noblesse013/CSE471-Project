const mongoose = require("mongoose");
const { accountIdCode, usernameBase, firstFreeUsername, USERNAME_MAX } = require("../utils/accounts");

// "host" is an Event Host. "admin" accounts are created with scripts/createAdmin.js, never through registration.
// "collector" accounts are created by an approved coordinator (#82), so they are not public sign-up roles.
const ROLES = ["host", "vendor", "donor", "coordinator", "collector", "admin"];
const PUBLIC_ROLES = ["host", "vendor", "donor", "coordinator"];
const ROLES_NEEDING_VERIFICATION = ["vendor", "coordinator"];
// Orphanage and outreach coordinators are treated differently when accepting food (Module 3).
const COORDINATOR_TYPES = ["orphanage", "outreach"];
// "pending" = waiting for an admin to verify credentials (vendors and coordinators only).
const USER_STATUSES = ["active", "pending", "rejected"];

const userSchema = new mongoose.Schema({
  name: {
    type: String,
    required: true,
    trim: true,
    minlength: 2,
    maxlength: 80
  },
  email: {
    type: String,
    required: true,
    unique: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/
  },
  // Never returned by queries unless asked for with .select("+passwordHash").
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ROLES, required: true },
  // Required for coordinators, null for everyone else.
  coordinatorType: {
    type: String,
    enum: [...COORDINATOR_TYPES, null],
    default: null,
    required() {
      return this.role === "coordinator";
    }
  },
  // Raised whenever the password or role is reset. A session only works while it carries the
  // current number, so a reset ends every older session even if deleting them fails.
  sessionVersion: { type: Number, default: 0, min: 0 },
  // A coordinator can deactivate their collectors (#82). Login and loadUser check this, so a
  // deactivated account cannot keep using an old session.
  isActive: { type: Boolean, default: true },
  // Telegram linking (#86). The chat id is private: only the Telegram controller selects it with
  // .select("+telegramChatId"), and toPublic() never includes it. Unique (sparse: unlinked users
  // have no value), so two accounts can never share one chat, even if both link at the same moment.
  telegramChatId: { type: String, trim: true, select: false, unique: true, sparse: true },
  telegramReminders: { type: Boolean, default: false },
  telegramLinkedAt: { type: Date, default: null },
  status: {
    type: String,
    enum: USER_STATUSES,
    default() {
      return ROLES_NEEDING_VERIFICATION.includes(this.role) ? "pending" : "active";
    }
  },
  // The profile (utils/accounts.js). accountId (UT-7F3K9Q) is set once by the server and never
  // changes; username is unique and the person can change it; both are filled in on the first
  // save, or by ensureReadableIds() for accounts made before they existed.
  accountId: { type: String, default: undefined },
  username: { type: String, trim: true, lowercase: true, maxlength: USERNAME_MAX, default: undefined },
  phone: { type: String, trim: true, maxlength: 20, default: "" },
  // The profile photo on Cloudinary. publicId is never sent to the browser.
  avatar: {
    url: { type: String, default: null },
    publicId: { type: String, default: null }
  }
}, { timestamps: true });

userSchema.index({ accountId: 1 }, { unique: true, partialFilterExpression: { accountId: { $type: "string" } } });
userSchema.index({ username: 1 }, { unique: true, partialFilterExpression: { username: { $type: "string" } } });

// The first free username that starts from this person's email.
async function chooseUsername(Model, user) {
  const base = usernameBase(user.email, user.name);
  const others = await Model.find({ _id: { $ne: user._id }, username: new RegExp(`^${base.replace(/\./g, "\\.")}\\d*$`) })
    .select("username")
    .lean();
  return firstFreeUsername(base, new Set(others.map((u) => u.username)));
}

userSchema.pre("validate", async function assignReadableIds() {
  if (!this.accountId) this.accountId = accountIdCode();
  if (!this.username) this.username = await chooseUsername(this.constructor, this);
});

// Gives an account made before profiles existed (or written around save(), like the seeds) its
// accountId and username, once. Only fills in missing ones, so it is safe to call on every login.
userSchema.statics.ensureReadableIds = async function ensureReadableIds(user) {
  if (!user || (user.accountId && user.username)) return user;
  for (let attempt = 0; ; attempt += 1) {
    const set = {};
    if (!user.accountId) set.accountId = accountIdCode();
    if (!user.username) set.username = await chooseUsername(this, user);
    try {
      // Only where still missing, so two requests at once can't give one account two ids.
      const filter = { _id: user._id, ...(set.accountId ? { accountId: { $exists: false } } : {}), ...(set.username ? { username: { $exists: false } } : {}) };
      const result = await this.updateOne(filter, { $set: set }, { timestamps: false });
      if (!result.matchedCount) {
        const fresh = await this.findById(user._id).select("accountId username").lean();
        Object.assign(set, { accountId: fresh && fresh.accountId, username: fresh && fresh.username });
      }
      if (set.accountId) user.accountId = set.accountId;
      if (set.username) user.username = set.username;
      return user;
    } catch (error) {
      if (!(error && error.code === 11000) || attempt >= 4) throw error;
    }
  }
};

// Fills in every account still missing them (scripts/assignReadableIds.js). Returns how many.
userSchema.statics.assignMissingReadableIds = async function assignMissingReadableIds() {
  const missing = await this.find({ $or: [{ accountId: { $exists: false } }, { username: { $exists: false } }] })
    .select("email name accountId username")
    .sort({ createdAt: 1, _id: 1 });
  for (const user of missing) await this.ensureReadableIds(user);
  return missing.length;
};

// The public shape of a user. Use this instead of sending the document itself.
userSchema.methods.toPublic = function toPublic() {
  return {
    _id: this._id,
    name: this.name,
    email: this.email,
    role: this.role,
    coordinatorType: this.coordinatorType,
    status: this.status,
    accountId: this.accountId || null,
    username: this.username || null,
    phone: this.phone || "",
    avatarUrl: (this.avatar && this.avatar.url) || null,
    createdAt: this.createdAt
  };
};

module.exports = mongoose.model("User", userSchema);
module.exports.ROLES = ROLES;
module.exports.PUBLIC_ROLES = PUBLIC_ROLES;
module.exports.ROLES_NEEDING_VERIFICATION = ROLES_NEEDING_VERIFICATION;
module.exports.USER_STATUSES = USER_STATUSES;
module.exports.COORDINATOR_TYPES = COORDINATOR_TYPES;
