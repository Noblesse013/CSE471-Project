const mongoose = require("mongoose");

// A logged-in browser. The cookie holds a random token; only its SHA-256 hash is stored here,
// so a leaked database cannot be used to log in. Logging out deletes the document.
const sessionSchema = new mongoose.Schema({
  tokenHash: { type: String, required: true, unique: true, match: /^[a-f0-9]{64}$/ },
  user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
  // MongoDB removes the document once this time passes (TTL index).
  expiresAt: { type: Date, required: true, expires: 0 }
}, { timestamps: { createdAt: true, updatedAt: false } });

module.exports = mongoose.model("Session", sessionSchema);
