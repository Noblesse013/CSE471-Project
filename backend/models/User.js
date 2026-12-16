const mongoose = require("mongoose");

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
  }
}, { timestamps: true });

// The public shape of a user. Use this instead of sending the document itself.
userSchema.methods.toPublic = function toPublic() {
  return {
    _id: this._id,
    name: this.name,
    email: this.email,
    role: this.role,
    coordinatorType: this.coordinatorType,
    status: this.status,
    createdAt: this.createdAt
  };
};

module.exports = mongoose.model("User", userSchema);
module.exports.ROLES = ROLES;
module.exports.PUBLIC_ROLES = PUBLIC_ROLES;
module.exports.ROLES_NEEDING_VERIFICATION = ROLES_NEEDING_VERIFICATION;
module.exports.USER_STATUSES = USER_STATUSES;
module.exports.COORDINATOR_TYPES = COORDINATOR_TYPES;
