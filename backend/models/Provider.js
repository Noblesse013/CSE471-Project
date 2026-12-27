const mongoose = require("mongoose");
const { providerSlugBase, fitsBase, firstFreeSlug } = require("../utils/slugs");

// One document per provider. Packages, availability, notifications and the credential
// review are embedded so a provider and everything it owns are read and saved together.
const CATEGORIES = ["venue", "restaurant", "caterer", "event_planner"];
// Only these categories host events, so only they can allow or refuse outside caterers.
const HOSTING_CATEGORIES = ["venue", "restaurant"];
const PRICING_TYPES = ["per_guest", "flat"];
const SHIFT_NAMES = ["morning", "afternoon", "evening"];
const CREDENTIAL_STATUSES = ["not_submitted", "pending", "approved", "rejected"];
const DOCUMENT_TYPES = ["trade_license", "national_id", "tax_certificate", "food_safety_license", "venue_permit", "other"];
// Every vendor needs these three before they can submit for review (#19).
const REQUIRED_DOCUMENT_TYPES = ["trade_license", "tax_certificate", "food_safety_license"];
// Credential files: PDF, JPG or PNG, at most 4 MB (Vercel refuses requests over about 4.5 MB).
const CREDENTIAL_FILE_TYPES = ["application/pdf", "image/jpeg", "image/png"];
const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;
const NOTIFICATION_TYPES = ["credential", "package", "availability", "system"];
const MAX_NOTIFICATIONS = 100;
const MAX_PHOTOS = 6;
// Package prices are whole taka (BDT), at most 1 crore taka (#17). See utils/packagePrice.js.
const MAX_PACKAGE_PRICE = 10000000;
const MAX_INCLUSIONS = 20;

const DEFAULT_SHIFTS = [
  { name: "morning", startTime: "08:00", endTime: "12:00", isAvailable: true },
  { name: "afternoon", startTime: "13:00", endTime: "17:00", isAvailable: true },
  { name: "evening", startTime: "18:00", endTime: "23:00", isAvailable: true }
];

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const locationSchema = new mongoose.Schema(
  {
    address: { type: String, trim: true, maxlength: 300, default: "" },
    area: { type: String, trim: true, maxlength: 100, default: "" },
    city: { type: String, trim: true, maxlength: 100, default: "" },
    lat: { type: Number, min: -90, max: 90, default: null },
    lon: { type: Number, min: -180, max: 180, default: null }
  },
  { _id: false }
);

const packageSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    description: { type: String, trim: true, maxlength: 1000, default: "" },
    pricingType: { type: String, enum: PRICING_TYPES, required: true },
    price: {
      type: Number,
      required: true,
      min: 0,
      max: MAX_PACKAGE_PRICE,
      validate: { validator: Number.isInteger, message: "price must be whole taka." }
    },
    minGuests: { type: Number, min: 1, default: 1 },
    maxGuests: { type: Number, min: 1, default: null },
    inclusions: { type: [{ type: String, trim: true, maxlength: 100 }], default: [] },
    // false = deactivated: hidden from hosts but kept, so old records still point at it.
    isActive: { type: Boolean, default: true }
  },
  { timestamps: true }
);

const blackoutDateSchema = new mongoose.Schema(
  {
    date: { type: String, required: true, match: DATE_PATTERN },
    reason: { type: String, trim: true, maxlength: 200, default: "" }
  },
  { _id: false }
);

const shiftSchema = new mongoose.Schema(
  {
    name: { type: String, enum: SHIFT_NAMES, required: true },
    startTime: { type: String, required: true, match: TIME_PATTERN },
    endTime: { type: String, required: true, match: TIME_PATTERN },
    isAvailable: { type: Boolean, default: true }
  },
  { _id: false }
);

const notificationSchema = new mongoose.Schema({
  type: { type: String, enum: NOTIFICATION_TYPES, default: "system" },
  title: { type: String, required: true, trim: true, maxlength: 150 },
  message: { type: String, trim: true, maxlength: 1000, default: "" },
  read: { type: Boolean, default: false },
  createdAt: { type: Date, required: true, default: Date.now }
});

// One business document. Since #19 the file is stored privately in Cloudinary ("authenticated"):
// publicId and the fields after it locate it there. They and `url` are never sent to the browser;
// the owner and admins open the file through GET /api/providers/:id/documents/:documentId/file.
// `url` is only set on older documents that were submitted as links.
const documentSchema = new mongoose.Schema({
  type: { type: String, enum: DOCUMENT_TYPES, required: true },
  url: { type: String, trim: true, maxlength: 2000, default: "" },
  fileName: { type: String, trim: true, maxlength: 200, default: "" },
  publicId: { type: String, trim: true, maxlength: 300, default: "" },
  resourceType: { type: String, enum: ["image", "raw"], default: "image" },
  deliveryType: { type: String, enum: ["upload", "authenticated"], default: "authenticated" },
  format: { type: String, trim: true, maxlength: 20, default: "" },
  mimeType: { type: String, enum: [...CREDENTIAL_FILE_TYPES, ""], default: "" },
  bytes: { type: Number, min: 0, default: 0 },
  uploadedAt: { type: Date, required: true, default: Date.now }
});

// A profile photo stored in Cloudinary (utils/upload.js). publicId is what deletes it there.
const photoSchema = new mongoose.Schema({
  url: { type: String, required: true, trim: true, maxlength: 2000 },
  publicId: { type: String, required: true, trim: true, maxlength: 300 }
});

const credentialSchema = new mongoose.Schema(
  {
    status: { type: String, enum: CREDENTIAL_STATUSES, default: "not_submitted" },
    documents: { type: [documentSchema], default: [] },
    submittedAt: { type: Date, default: null },
    reviewedAt: { type: Date, default: null },
    reviewedBy: { type: String, trim: true, default: null },
    reviewNote: { type: String, trim: true, maxlength: 1000, default: "" },
    rejectionReason: { type: String, trim: true, maxlength: 1000, default: "" }
  },
  { _id: false }
);

const providerSchema = new mongoose.Schema(
  {
    // The vendor account this profile belongs to: one profile per account. Always set from
    // req.user on the server, never from the request body.
    owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 100 },
    category: { type: String, enum: CATEGORIES, required: true },
    email: { type: String, required: true, trim: true, lowercase: true, unique: true, maxlength: 200 },
    phone: { type: String, trim: true, maxlength: 30, default: "" },
    description: { type: String, trim: true, maxlength: 2000, default: "" },
    location: { type: locationSchema, default: () => ({}) },
    photos: {
      type: [photoSchema],
      default: [],
      validate: { validator: (photos) => photos.length <= MAX_PHOTOS, message: `At most ${MAX_PHOTOS} photos.` }
    },
    capacity: {
      minGuests: { type: Number, min: 1, default: 1 },
      maxGuests: { type: Number, min: 1, default: null }
    },
    outsideCatering: {
      allowed: { type: Boolean, default: false },
      fee: { type: Number, min: 0, default: 0 }
    },
    packages: { type: [packageSchema], default: [] },
    blackoutDates: { type: [blackoutDateSchema], default: [] },
    shifts: { type: [shiftSchema], default: () => DEFAULT_SHIFTS.map((s) => ({ ...s })) },
    notifications: { type: [notificationSchema], default: [] },
    credential: { type: credentialSchema, default: () => ({}) },
    isActive: { type: Boolean, default: true },
    // Demo data only (scripts/seedMoreVendors.js): a listing that uses a real business's name with
    // example photos and prices. The site labels it "Sample listing" instead of "Verified".
    isSample: { type: Boolean, default: false },
    // The readable part of the profile's address, /vendors/<slug> (utils/slugs.js). Set by the
    // server from the name and city, never from the request body. A rename gives a new slug and
    // keeps the old ones in previousSlugs, so links people already shared still open.
    slug: { type: String, trim: true, lowercase: true, maxlength: 80, default: undefined },
    previousSlugs: { type: [String], default: [] },
    seedKey: { type: String, unique: true, sparse: true }
  },
  { timestamps: true, collection: "providers", optimisticConcurrency: true }
);

providerSchema.index({ category: 1, "credential.status": 1 });
providerSchema.index({ slug: 1 }, { unique: true, partialFilterExpression: { slug: { $type: "string" } } });
providerSchema.index({ previousSlugs: 1 });

// The slug this profile should have, given the others: unchanged while it still fits the name,
// otherwise the first free one. A slug another profile used before is never handed out, so its
// old links keep going to that profile.
async function chooseSlug(Model, provider) {
  const base = providerSlugBase({ name: provider.name, city: provider.location && provider.location.city, id: provider._id });
  if (provider.slug && fitsBase(provider.slug, base)) return provider.slug;
  const sameBase = new RegExp(`^${base}(-\\d+)?$`);
  const others = await Model.find({ _id: { $ne: provider._id }, $or: [{ slug: sameBase }, { previousSlugs: sameBase }] })
    .select("slug previousSlugs")
    .lean();
  const taken = new Set(others.flatMap((p) => [p.slug, ...(p.previousSlugs || [])]).filter(Boolean));
  return firstFreeSlug(base, taken);
}

providerSchema.pre("validate", async function assignSlug() {
  if (this.slug && !this.isModified("name")) return;
  const next = await chooseSlug(this.constructor, this);
  if (next === this.slug) return;
  const previous = new Set(this.previousSlugs || []);
  if (this.slug) previous.add(this.slug);
  previous.delete(next); // renamed back
  this.previousSlugs = [...previous].slice(-20);
  this.slug = next;
});

// GET /api/providers/<id or slug>: the provider's _id for a slug it has now or had before, or null.
providerSchema.statics.idForSlug = async function idForSlug(slug) {
  const found = (await this.findOne({ slug }).select("_id").lean()) || (await this.findOne({ previousSlugs: slug }).select("_id").lean());
  return found ? found._id : null;
};

// Gives every profile without a slug one, oldest first so the first comer gets the plain name.
// For records written around save() (the seed scripts, older data). Returns how many it set.
providerSchema.statics.assignMissingSlugs = async function assignMissingSlugs() {
  const missing = await this.find({ $or: [{ slug: { $exists: false } }, { slug: null }, { slug: "" }] })
    .select("name location.city slug previousSlugs")
    .sort({ createdAt: 1, _id: 1 });
  for (const provider of missing) {
    const slug = await chooseSlug(this, provider);
    await this.updateOne({ _id: provider._id }, { $set: { slug } }, { timestamps: false });
  }
  return missing.length;
};

module.exports = mongoose.model("Provider", providerSchema);
Object.assign(module.exports, {
  CATEGORIES,
  HOSTING_CATEGORIES,
  PRICING_TYPES,
  SHIFT_NAMES,
  CREDENTIAL_STATUSES,
  DOCUMENT_TYPES,
  REQUIRED_DOCUMENT_TYPES,
  CREDENTIAL_FILE_TYPES,
  MAX_DOCUMENT_BYTES,
  NOTIFICATION_TYPES,
  MAX_NOTIFICATIONS,
  MAX_PHOTOS,
  MAX_PACKAGE_PRICE,
  MAX_INCLUSIONS,
  DEFAULT_SHIFTS,
  TIME_PATTERN,
  DATE_PATTERN
});
