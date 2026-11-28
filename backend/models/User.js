const mongoose = require("mongoose");

// "host" is an Event Host. "admin" accounts are created with scripts/createAdmin.js, never through registration.
const ROLES = ["host", "vendor", "donor", "coordinator", "admin"];
const PUBLIC_ROLES = ["host", "vendor", "donor", "coordinator"];
const ROLES_NEEDING_VERIFICATION = ["vendor", "coordinator"];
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
    status: this.status,
    createdAt: this.createdAt
  };
};

module.exports = mongoose.model("User", userSchema);
module.exports.ROLES = ROLES;
module.exports.PUBLIC_ROLES = PUBLIC_ROLES;
module.exports.ROLES_NEEDING_VERIFICATION = ROLES_NEEDING_VERIFICATION;
module.exports.USER_STATUSES = USER_STATUSES;
