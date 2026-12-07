const mongoose = require("mongoose");
const { createHash, randomBytes } = require("node:crypto");

// A one-time code that connects a Telegram chat to a user account (#86). The settings page shows
// https://t.me/<bot>?start=<code>; when the user presses Start, Telegram sends the code to our
// webhook, which redeems it and saves the chat id on the user.
//
// Only the SHA-256 hash of the code is stored, so a database dump cannot be used to link a chat.
const LINK_MINUTES = 15;
const CODE_BYTES = 24;

const telegramLinkCodeSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, index: true },
    codeHash: { type: String, required: true, unique: true },
    // MongoDB deletes the document when this moment passes (TTL index).
    expiresAt: { type: Date, required: true, index: { expires: 0 } },
    usedAt: { type: Date, default: null }
  },
  { timestamps: true }
);

const hashCode = (code) => createHash("sha256").update(String(code)).digest("hex");

// Creates a new code and invalidates any unused code the user asked for before. The raw code is
// returned once and never stored.
telegramLinkCodeSchema.statics.issue = async function issue(userId) {
  await this.deleteMany({ user: userId, usedAt: null });
  const code = randomBytes(CODE_BYTES).toString("base64url");
  const expiresAt = new Date(Date.now() + LINK_MINUTES * 60 * 1000);
  await this.create({ user: userId, codeHash: hashCode(code), expiresAt });
  return { code, expiresAt };
};

// Claims a code exactly once. Returns the matching document, or null when the code is unknown,
// expired or already used. The update is atomic, so two simultaneous /start messages cannot both win.
telegramLinkCodeSchema.statics.redeem = function redeem(code) {
  if (!code) return Promise.resolve(null);
  return this.findOneAndUpdate(
    { codeHash: hashCode(code), usedAt: null, expiresAt: { $gt: new Date() } },
    { $set: { usedAt: new Date() } },
    { new: false }
  );
};

module.exports = mongoose.model("TelegramLinkCode", telegramLinkCodeSchema);
module.exports.LINK_MINUTES = LINK_MINUTES;
