const mongoose = require("mongoose");
const Provider = require("../models/Provider");
const Booking = require("../models/Booking");
const { ApiError } = require("../utils/apiResponse");
const { canSeeEverything, BOOKABLE_FILTER, filterBookable } = require("../middleware/providerAccess");
const { uploadFile, deleteFile, sendPrivateFile, IMAGE_TYPES } = require("../utils/upload");
const { markForReview } = require("../utils/verification");
const { attachBookedSlots, DEPOSIT_PERCENT } = require("../utils/bookings");
const { ratingFor, reviewsFor } = require("../utils/bookingReviews");
const {
  dayAvailability,
  publicDay,
  isValidDateString,
  todayInDhaka: todayString,
  addDays,
  daysBetween
} = require("../utils/availability");

const {
  CATEGORIES,
  HOSTING_CATEGORIES,
  PRICING_TYPES,
  SHIFT_NAMES,
  CREDENTIAL_STATUSES,
  DOCUMENT_TYPES,
  REQUIRED_DOCUMENT_TYPES,
  CREDENTIAL_FILE_TYPES,
  MAX_DOCUMENT_BYTES,
  MAX_NOTIFICATIONS,
  MAX_PHOTOS,
  MAX_PACKAGE_PRICE,
  MAX_INCLUSIONS,
  TIME_PATTERN,
  DATE_PATTERN
} = Provider;

const MAX_CALENDAR_DAYS = 90;
const DEFAULT_CALENDAR_DAYS = 30;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// ---------- small validation helpers (shared with the admin and search controllers) ----------

const bad = (message) => new ApiError(400, "VALIDATION_ERROR", message);
const isPlainObject = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isPositiveInt = (v) => Number.isInteger(v) && v > 0;

function requireBody(req) {
  if (!isPlainObject(req.body)) throw bad("Request body must be a JSON object.");
  return req.body;
}

function optionalString(body, field, { max = 1000, required = false, min = 0 } = {}) {
  const value = body[field];
  if (value === undefined || value === null) {
    if (required) throw bad(`${field} is required.`);
    return undefined;
  }
  if (typeof value !== "string") throw bad(`${field} must be a string.`);
  const trimmed = value.trim();
  if (required && !trimmed) throw bad(`${field} is required.`);
  if (trimmed.length < min) throw bad(`${field} must be at least ${min} characters.`);
  if (trimmed.length > max) throw bad(`${field} must be at most ${max} characters.`);
  return trimmed;
}

function parseOptionalInt(value, field) {
  if (value === undefined || value === null) return undefined;
  if (!isPositiveInt(value)) throw bad(`${field} must be a whole number greater than 0.`);
  return value;
}

// Query strings arrive as text: "120" -> 120
function parseQueryInt(value, field) {
  if (value === undefined || value === "") return undefined;
  if (!/^\d+$/.test(value) || Number(value) <= 0) throw bad(`${field} must be a whole number greater than 0.`);
  return Number(value);
}

function parseQueryBool(value, field) {
  if (value === undefined || value === "") return undefined;
  if (value === "true") return true;
  if (value === "false") return false;
  throw bad(`${field} must be true or false.`);
}

function requireObjectId(value, field = "id") {
  if (typeof value !== "string" || !mongoose.isValidObjectId(value) || !/^[0-9a-fA-F]{24}$/.test(value)) {
    throw new ApiError(400, "INVALID_ID", `Invalid ${field}.`);
  }
  return value;
}

// ---------- dates: "YYYY-MM-DD" in Dhaka time; the helpers are in utils/availability.js (#18) ----------

function requireDate(value, field, { allowPast = false } = {}) {
  if (value === undefined || value === null || value === "") throw bad(`${field} is required (YYYY-MM-DD).`);
  if (!isValidDateString(value)) throw bad(`${field} must be a real date in YYYY-MM-DD format.`);
  if (!allowPast && value < todayString()) throw bad(`${field} cannot be in the past.`);
  return value;
}

const toMinutes = (time) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

// ---------- shared provider logic ----------

async function findProvider(id) {
  requireObjectId(id, "provider id");
  const provider = await Provider.findById(id);
  if (!provider) throw new ApiError(404, "PROVIDER_NOT_FOUND", "Provider not found.");
  return provider;
}

// A credential document as the owner and admins see it (#19). The storage fields (url, publicId...)
// are never sent: the file is opened through fileUrl, an API route with a login check.
function documentView(provider, doc) {
  return {
    _id: doc._id,
    type: doc.type,
    fileName: doc.fileName,
    mimeType: doc.mimeType,
    bytes: doc.bytes,
    uploadedAt: doc.uploadedAt,
    fileUrl: doc.publicId ? `/api/providers/${provider._id}/documents/${doc._id}/file` : null
  };
}

const missingDocuments = (provider) =>
  REQUIRED_DOCUMENT_TYPES.filter((type) => !provider.credential.documents.some((d) => d.type === type));

// The credential with safe documents and the required types still missing.
function credentialView(provider) {
  const data = provider.credential.toObject ? provider.credential.toObject() : { ...provider.credential };
  return {
    ...data,
    documents: provider.credential.documents.map((doc) => documentView(provider, doc)),
    missingDocuments: missingDocuments(provider)
  };
}

// Notifications have their own endpoint, so they are left out of profile responses.
function profileView(provider) {
  const data = provider.toObject({ versionKey: false });
  data.credential = credentialView(provider);
  delete data.notifications;
  data.unreadNotifications = provider.notifications.filter((n) => !n.read).length;
  return data;
}

// What hosts and visitors see: no credential documents, review notes, notification counts or
// deactivated packages (#17). The owner and admins get the full profileView.
function publicView(provider, user) {
  const data = profileView(provider);
  if (canSeeEverything(user, provider)) return data;
  delete data.owner;
  delete data.unreadNotifications;
  data.credential = { status: provider.credential.status };
  data.packages = data.packages.filter((p) => p.isActive);
  return data;
}

function notify(provider, type, title, message) {
  provider.notifications.push({ type, title, message: message.slice(0, 1000), read: false, createdAt: new Date() });
  if (provider.notifications.length > MAX_NOTIFICATIONS) {
    provider.notifications.splice(0, provider.notifications.length - MAX_NOTIFICATIONS);
  }
}

function rethrowDuplicateEmail(error) {
  if (error && error.code === 11000 && error.keyPattern && error.keyPattern.email) {
    throw new ApiError(409, "PROVIDER_EMAIL_TAKEN", "Another provider already uses this email.");
  }
  if (error && error.code === 11000 && error.keyPattern && error.keyPattern.owner) throw profileExists();
  throw error;
}

const profileExists = () =>
  new ApiError(409, "PROFILE_EXISTS", "You already have a vendor profile. Edit it instead of creating a new one.");

// ---------- input parsers for profile fields ----------

function parseLocation(value) {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) throw bad("location must be an object.");
  const location = {};
  for (const [field, max] of [["address", 300], ["area", 100], ["city", 100]]) {
    const v = optionalString(value, field, { max });
    if (v !== undefined) location[field] = v;
  }
  for (const [field, limit] of [["lat", 90], ["lon", 180]]) {
    const v = value[field];
    if (v === undefined || v === null) continue;
    if (typeof v !== "number" || !Number.isFinite(v) || Math.abs(v) > limit) {
      throw bad(`location.${field} must be a number between -${limit} and ${limit}.`);
    }
    location[field] = v;
  }
  return location;
}

function parseOutsideCatering(value, category) {
  if (value === undefined) return undefined;
  if (!isPlainObject(value)) throw bad("outsideCatering must be an object like { allowed: true, fee: 5000 }.");
  const result = {};
  if (value.allowed !== undefined) {
    if (typeof value.allowed !== "boolean") throw bad("outsideCatering.allowed must be true or false.");
    result.allowed = value.allowed;
  }
  if (value.fee !== undefined) {
    if (typeof value.fee !== "number" || !Number.isFinite(value.fee) || !(value.fee >= 0)) throw bad("outsideCatering.fee must be 0 or more.");
    result.fee = value.fee;
  }
  if (result.allowed && !HOSTING_CATEGORIES.includes(category)) {
    throw bad(`Only ${HOSTING_CATEGORIES.join(" and ")} providers host events, so only they can allow outside catering.`);
  }
  return result;
}

function parseCapacity(body, current = { minGuests: 1, maxGuests: null }) {
  const minGuests = parseOptionalInt(body.minGuests, "minGuests");
  const maxGuests = parseOptionalInt(body.maxGuests, "maxGuests");
  const next = {
    minGuests: minGuests ?? current.minGuests ?? 1,
    maxGuests: maxGuests ?? current.maxGuests ?? null
  };
  if (next.maxGuests !== null && next.minGuests > next.maxGuests) throw bad("minGuests cannot be more than maxGuests.");
  return next;
}

// ================= Profiles =================

// POST /api/providers   (logged-in vendor without a profile; owner comes from the session)
// owner, credential, photos and notifications in the body are ignored: a vendor never sets them.
async function createProvider(req, res) {
  const body = requireBody(req);
  const name = optionalString(body, "name", { required: true, min: 2, max: 100 });
  if (!CATEGORIES.includes(body.category)) throw bad(`category must be one of: ${CATEGORIES.join(", ")}.`);
  // The contact email defaults to the vendor's login email.
  const email = optionalString(body, "email", { max: 200 }) || req.user.email;
  if (!EMAIL_PATTERN.test(email)) throw bad("email is not a valid email address.");
  if (await Provider.exists({ owner: req.user._id })) throw profileExists();

  const data = {
    owner: req.user._id,
    name,
    category: body.category,
    email: email.toLowerCase(),
    phone: optionalString(body, "phone", { max: 30 }) ?? "",
    description: optionalString(body, "description", { max: 2000 }) ?? "",
    location: parseLocation(body.location) ?? {},
    outsideCatering: { allowed: false, fee: 0, ...parseOutsideCatering(body.outsideCatering, body.category) }
  };
  if (body.capacity !== undefined) {
    if (!isPlainObject(body.capacity)) throw bad("capacity must be an object like { minGuests, maxGuests }.");
    data.capacity = parseCapacity(body.capacity);
  }

  const provider = new Provider(data);
  notify(provider, "system", "Welcome to UTSHOB", "Add your packages and upload your documents to get verified.");
  await provider.save().catch(rethrowDuplicateEmail);
  res.status(201).json({ success: true, message: "Provider created.", data: profileView(provider) });
}

// GET /api/providers?category=venue&credentialStatus=approved&city=Dhaka&active=true
// Admins see every provider. Everyone else (vendors included) sees bookable providers only (#21).
async function listProviders(req, res) {
  const isAdmin = Boolean(req.user) && req.user.role === "admin";
  const { category, credentialStatus, city } = req.query;
  const filter = {};
  if (category !== undefined) {
    if (!CATEGORIES.includes(category)) throw bad(`category must be one of: ${CATEGORIES.join(", ")}.`);
    filter.category = category;
  }
  if (credentialStatus !== undefined) {
    if (!CREDENTIAL_STATUSES.includes(credentialStatus)) {
      throw bad(`credentialStatus must be one of: ${CREDENTIAL_STATUSES.join(", ")}.`);
    }
    filter["credential.status"] = credentialStatus;
  }
  const active = parseQueryBool(req.query.active, "active");
  if (active !== undefined) filter.isActive = active;
  if (!isAdmin) {
    if (credentialStatus !== undefined && credentialStatus !== "approved") {
      throw new ApiError(403, "FORBIDDEN", "Only admins can list providers that are not approved.");
    }
    if (active === false) throw new ApiError(403, "FORBIDDEN", "Only admins can list inactive providers.");
    Object.assign(filter, BOOKABLE_FILTER);
  }
  if (city) filter["location.city"] = new RegExp(`^${escapeRegex(city)}$`, "i");

  // Read fresh on every request (never cached), so a revoked vendor is gone from the next list.
  const found = await Provider.find(filter).sort({ name: 1 });
  const providers = isAdmin ? found : await filterBookable(found);
  const data = providers.map((p) => publicView(p, req.user));
  res.json({ success: true, count: data.length, data });
}

// GET /api/providers/:id   (routes/api/providerRoutes.js hides non-bookable profiles from others, #21)
async function getProvider(req, res) {
  const provider = await findProvider(req.params.id);
  // "At a glance" on the profile: only facts Utshob knows, never what a vendor claims about itself.
  const [rating, completedBookings] = await Promise.all([
    ratingFor(provider._id),
    Booking.countDocuments({ provider: provider._id, status: "completed" })
  ]);
  const glance = { completedBookings, joinedAt: provider.createdAt || null, depositPercent: DEPOSIT_PERCENT };
  res.json({ success: true, data: { ...publicView(provider, req.user), rating, glance } }); // #101
}

// GET /api/providers/:id/reviews (anyone who may see the profile) -> its reviews, newest first (#101).
async function listProviderReviews(req, res) {
  const provider = await findProvider(req.params.id);
  res.json({ success: true, data: { rating: await ratingFor(provider._id), reviews: await reviewsFor(provider._id) } });
}

// GET /api/providers/me   (the logged-in vendor's own profile; 404 until they create one)
async function getMyProvider(req, res) {
  const provider = await Provider.findOne({ owner: req.user._id });
  if (!provider) throw new ApiError(404, "PROFILE_NOT_FOUND", "You have not created your vendor profile yet.");
  res.json({ success: true, data: profileView(provider) });
}

const UPDATABLE_FIELDS = ["name", "description", "email", "phone", "location", "outsideCatering", "isActive"];
const FIELD_ENDPOINTS = {
  capacity: "PUT /api/providers/:id/capacity",
  packages: "/api/providers/:id/packages",
  blackoutDates: "/api/providers/:id/availability/blackout-dates",
  shifts: "PUT /api/providers/:id/availability/shifts/:shift",
  notifications: "PUT /api/providers/:id/notifications",
  credential: "POST /api/providers/:id/documents",
  photos: "POST /api/providers/:id/photos",
  category: null,
  owner: null
};

// PUT /api/providers/:id   (owner only, see routes). Does not touch credential, so the approval stays.
async function updateProvider(req, res) {
  const body = requireBody(req);
  const keys = Object.keys(body);
  if (!keys.length) throw bad(`Send at least one of: ${UPDATABLE_FIELDS.join(", ")}.`);
  for (const key of keys) {
    if (key in FIELD_ENDPOINTS) {
      throw bad(FIELD_ENDPOINTS[key] ? `${key} cannot be changed here. Use ${FIELD_ENDPOINTS[key]}.` : `${key} cannot be changed.`);
    }
    if (!UPDATABLE_FIELDS.includes(key)) throw bad(`Unknown field: ${key}.`);
  }

  const provider = await findProvider(req.params.id);
  const name = optionalString(body, "name", { min: 2, max: 100 });
  if (name !== undefined) provider.name = name;
  const description = optionalString(body, "description", { max: 2000 });
  if (description !== undefined) provider.description = description;
  const phone = optionalString(body, "phone", { max: 30 });
  if (phone !== undefined) provider.phone = phone;
  const email = optionalString(body, "email", { max: 200 });
  if (email !== undefined) {
    if (!EMAIL_PATTERN.test(email)) throw bad("email is not a valid email address.");
    provider.email = email.toLowerCase();
  }
  const location = parseLocation(body.location);
  if (location) Object.assign(provider.location, location);
  const outsideCatering = parseOutsideCatering(body.outsideCatering, provider.category);
  if (outsideCatering) Object.assign(provider.outsideCatering, outsideCatering);
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") throw bad("isActive must be true or false.");
    provider.isActive = body.isActive;
  }

  await provider.save().catch(rethrowDuplicateEmail);
  res.json({ success: true, message: "Provider updated.", data: profileView(provider) });
}

// "C:\fakepath\license.pdf" -> "license.pdf", without control characters, at most 200 characters.
function cleanFileName(name, fallback) {
  const base = String(name || "").split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, "").trim();
  return (base || fallback).slice(0, 200);
}

// Puts a credential back into the admin's queue.
function markPending(provider, now) {
  provider.credential.status = "pending";
  provider.credential.submittedAt = now;
  provider.credential.reviewedAt = null;
  provider.credential.reviewedBy = null;
  provider.credential.reviewNote = "";
  provider.credential.rejectionReason = "";
}

// POST /api/providers/:id/documents   multipart/form-data: "type" + one file in "file" (owner only)
// PDF, JPG or PNG (checked from the file's bytes), at most 4 MB, stored privately in Cloudinary.
// One document per type: uploading a type again replaces it and deletes the old file.
// Changing a document of an approved provider sends it back to review: the credential and the
// account (User.status, #20) both become pending. Otherwise nothing changes until the vendor presses
// "Submit for review". A vendor can never make themselves approved.
async function submitDocument(req, res) {
  const type = isPlainObject(req.body) ? req.body.type : undefined;
  if (!DOCUMENT_TYPES.includes(type)) throw bad(`type must be one of: ${DOCUMENT_TYPES.join(", ")}.`);
  const provider = await findProvider(req.params.id);

  const stored = await uploadFile(req.file, {
    folder: `utshob/credentials/${provider._id}`,
    allowedTypes: CREDENTIAL_FILE_TYPES,
    maxBytes: MAX_DOCUMENT_BYTES,
    privateFile: true
  });
  const now = new Date();
  const status = provider.credential.status;
  const old = provider.credential.documents.find((d) => d.type === type);
  const oldFile = old && old.publicId ? { publicId: old.publicId, resourceType: old.resourceType, deliveryType: old.deliveryType } : null;

  // Saves only if no admin reviewed the credential since it was read (otherwise 409).
  provider.$where = { "credential.status": status };
  if (old) old.deleteOne();
  provider.credential.documents.push({
    type,
    fileName: cleanFileName(req.file.originalname, type),
    publicId: stored.publicId,
    resourceType: stored.resourceType,
    deliveryType: stored.deliveryType,
    format: stored.format,
    mimeType: stored.type,
    bytes: stored.bytes,
    uploadedAt: now
  });
  if (status === "approved") {
    markPending(provider, now);
    notify(provider, "credential", "Documents changed", "You changed a document, so an admin will review your documents again.");
  }
  try {
    await provider.save();
  } catch (error) {
    await deleteFile(stored.publicId, stored.resourceType, stored.deliveryType); // nothing points to it
    throw error;
  }
  if (status === "approved") await markForReview(provider.owner);
  if (oldFile) await deleteFile(oldFile.publicId, oldFile.resourceType, oldFile.deliveryType);

  res.status(old ? 200 : 201).json({
    success: true,
    message: old ? "Document replaced." : "Document uploaded.",
    data: credentialView(provider)
  });
}

// POST /api/providers/:id/documents/submit   (owner only) needs every required document.
// not_submitted or rejected -> pending, submittedAt = now, and User.status -> pending too (#20), so a
// rejected vendor shows in the admin queue again. Only the admin's decision makes anyone active.
async function submitForReview(req, res) {
  const provider = await findProvider(req.params.id);
  const { status } = provider.credential;
  if (status === "pending") throw new ApiError(409, "CREDENTIAL_ALREADY_PENDING", "Your documents are already waiting for review.");
  if (status === "approved") throw new ApiError(409, "CREDENTIAL_ALREADY_APPROVED", "You are already verified.");
  const missing = missingDocuments(provider);
  if (missing.length) throw new ApiError(409, "MISSING_DOCUMENTS", `Upload these documents first: ${missing.join(", ")}.`);

  provider.$where = { "credential.status": status };
  markPending(provider, new Date());
  notify(
    provider,
    "credential",
    status === "rejected" ? "Documents resubmitted" : "Documents submitted",
    "Your documents are waiting for admin review."
  );
  await provider.save();
  await markForReview(provider.owner);
  res.json({ success: true, message: "Documents submitted for review.", data: credentialView(provider) });
}

// GET /api/providers/:id/documents/:documentId/file   (owner vendor or admin only, see routes)
// Streams the private file from Cloudinary. No file link is ever sent or logged.
async function getDocumentFile(req, res) {
  requireObjectId(req.params.documentId, "document id");
  const provider = await findProvider(req.params.id);
  const doc = provider.credential.documents.id(req.params.documentId);
  if (!doc) throw new ApiError(404, "DOCUMENT_NOT_FOUND", "Document not found.");
  if (!doc.publicId) {
    throw new ApiError(404, "DOCUMENT_FILE_UNAVAILABLE", "This document was sent as a link before file uploads existed. Upload the file again.");
  }
  await sendPrivateFile(res, { ...doc.toObject(), fileName: doc.fileName || `${doc.type}.${doc.format || "file"}` });
}

// ================= Photos =================

const tooManyPhotos = () => new ApiError(409, "TOO_MANY_PHOTOS", `A profile can have at most ${MAX_PHOTOS} photos. Remove one first.`);

// POST /api/providers/:id/photos   multipart/form-data, one JPG/PNG/WebP (max 2 MB) in the "photo" field
async function addPhoto(req, res) {
  const provider = await findProvider(req.params.id);
  // Checked before uploading so a full profile never sends a file to Cloudinary.
  if (provider.photos.length >= MAX_PHOTOS) throw tooManyPhotos();

  const { url, publicId } = await uploadFile(req.file, { folder: `utshob/vendors/${provider._id}`, allowedTypes: IMAGE_TYPES });
  // Atomic: two uploads at once cannot push the profile past the limit.
  const updated = await Provider.findOneAndUpdate(
    { _id: provider._id, [`photos.${MAX_PHOTOS - 1}`]: { $exists: false } },
    { $push: { photos: { url, publicId } }, $inc: { __v: 1 } },
    { new: true, runValidators: true }
  );
  if (!updated) {
    await deleteFile(publicId);
    throw tooManyPhotos();
  }
  res.status(201).json({ success: true, message: "Photo added.", data: updated.photos });
}

// DELETE /api/providers/:id/photos/:photoId   removes it from the profile, then from Cloudinary
async function removePhoto(req, res) {
  requireObjectId(req.params.id, "provider id");
  requireObjectId(req.params.photoId, "photo id");
  const before = await Provider.findOneAndUpdate(
    { _id: req.params.id, "photos._id": req.params.photoId },
    { $pull: { photos: { _id: req.params.photoId } }, $inc: { __v: 1 } },
    { new: false }
  );
  if (!before) {
    await findProvider(req.params.id); // 404 if the provider does not exist
    throw new ApiError(404, "PHOTO_NOT_FOUND", "Photo not found.");
  }
  const removed = before.photos.find((p) => String(p._id) === req.params.photoId);
  await deleteFile(removed.publicId);
  res.json({
    success: true,
    message: "Photo removed.",
    data: before.photos.filter((p) => String(p._id) !== req.params.photoId)
  });
}

// ================= Packages =================

function findPackage(provider, packageId) {
  requireObjectId(packageId, "package id");
  const pkg = provider.packages.id(packageId);
  if (!pkg) throw new ApiError(404, "PACKAGE_NOT_FOUND", "Package not found.");
  return pkg;
}

// Validates a full package (after merging an update), including rules that depend on the provider.
function checkPackage(provider, pkg, packageId = null) {
  if (!pkg.name || pkg.name.length < 2) throw bad("name is required (at least 2 characters).");
  if (!PRICING_TYPES.includes(pkg.pricingType)) throw bad(`pricingType must be one of: ${PRICING_TYPES.join(", ")}.`);
  // Whole taka (BDT) only, so totals never have rounding errors (#17).
  if (!Number.isInteger(pkg.price) || pkg.price < 0 || pkg.price > MAX_PACKAGE_PRICE) {
    throw bad(`price must be a whole number of taka from 0 to ${MAX_PACKAGE_PRICE.toLocaleString("en-US")}.`);
  }
  if (pkg.maxGuests != null && pkg.minGuests > pkg.maxGuests) throw bad("minGuests cannot be more than maxGuests.");
  if (!pkg.inclusions.length) throw bad("Add at least one inclusion (what the package includes).");
  if (pkg.inclusions.length > MAX_INCLUSIONS) throw bad(`A package can have at most ${MAX_INCLUSIONS} inclusions.`);

  const duplicate = provider.packages.some(
    (p) => String(p._id) !== String(packageId) && p.name.toLowerCase() === pkg.name.toLowerCase()
  );
  if (duplicate) throw new ApiError(409, "PACKAGE_NAME_TAKEN", "This provider already has a package with that name.");

  const cap = provider.capacity.maxGuests;
  if (cap != null && (pkg.minGuests > cap || (pkg.maxGuests != null && pkg.maxGuests > cap))) {
    throw new ApiError(409, "PACKAGE_EXCEEDS_CAPACITY", `This provider can host at most ${cap} guests.`);
  }
}

function parsePackageFields(body) {
  const fields = {};
  const name = optionalString(body, "name", { max: 100 });
  if (name !== undefined) fields.name = name;
  const description = optionalString(body, "description", { max: 1000 });
  if (description !== undefined) fields.description = description;
  if (body.pricingType !== undefined) fields.pricingType = body.pricingType;
  if (body.price !== undefined) fields.price = body.price;
  const minGuests = parseOptionalInt(body.minGuests, "minGuests");
  if (minGuests !== undefined) fields.minGuests = minGuests;
  if (body.maxGuests === null) fields.maxGuests = null;
  else {
    const maxGuests = parseOptionalInt(body.maxGuests, "maxGuests");
    if (maxGuests !== undefined) fields.maxGuests = maxGuests;
  }
  if (body.inclusions !== undefined) {
    if (!Array.isArray(body.inclusions) || body.inclusions.some((i) => typeof i !== "string" || !i.trim() || i.length > 100)) {
      throw bad("inclusions must be a list of short text items.");
    }
    // Trimmed, and the same item twice (any case) is kept once.
    const seen = new Set();
    fields.inclusions = body.inclusions.map((i) => i.trim()).filter((i) => !seen.has(i.toLowerCase()) && seen.add(i.toLowerCase()));
  }
  if (body.isActive !== undefined) {
    if (typeof body.isActive !== "boolean") throw bad("isActive must be true or false.");
    fields.isActive = body.isActive;
  }
  return fields;
}

// GET /api/providers/:id/packages?active=true
// The owner and admins see every package and can filter by active. Everyone else sees active ones only.
async function listPackages(req, res) {
  let active = parseQueryBool(req.query.active, "active");
  const provider = await findProvider(req.params.id);
  if (!canSeeEverything(req.user, provider)) {
    if (active === false) throw new ApiError(403, "FORBIDDEN", "Only the owner can see deactivated packages.");
    active = true;
  }
  const data = provider.packages.filter((p) => active === undefined || p.isActive === active);
  res.json({ success: true, count: data.length, data });
}

// POST /api/providers/:id/packages
async function createPackage(req, res) {
  const fields = parsePackageFields(requireBody(req));
  const provider = await findProvider(req.params.id);
  const pkg = { minGuests: 1, maxGuests: null, inclusions: [], isActive: true, description: "", ...fields };
  checkPackage(provider, pkg);

  provider.packages.push(pkg);
  await provider.save();
  const created = provider.packages[provider.packages.length - 1];
  res.status(201).json({ success: true, message: "Package created.", data: created });
}

// PUT /api/providers/:id/packages/:packageId
async function updatePackage(req, res) {
  const fields = parsePackageFields(requireBody(req));
  if (!Object.keys(fields).length) throw bad("Send at least one package field to change.");
  const provider = await findProvider(req.params.id);
  const pkg = findPackage(provider, req.params.packageId);
  // Switching a package off is always allowed, even if an older package breaks a newer rule.
  const onlyDeactivates = Object.keys(fields).length === 1 && fields.isActive === false;
  if (!onlyDeactivates) checkPackage(provider, { ...pkg.toObject(), ...fields }, pkg._id);

  pkg.set(fields);
  await provider.save();
  res.json({ success: true, message: "Package updated.", data: pkg });
}

// DELETE /api/providers/:id/packages/:packageId
// Deactivates instead of deleting (#17): hosts stop seeing it, but it stays in the database so
// quotations and bookings (Module 3) that point at it still work. PUT { isActive: true } turns it back on.
async function deactivatePackage(req, res) {
  const provider = await findProvider(req.params.id);
  const pkg = findPackage(provider, req.params.packageId);
  if (pkg.isActive) {
    pkg.isActive = false;
    await provider.save();
  }
  res.json({ success: true, message: "Package deactivated.", data: pkg });
}

// ================= Capacity =================

// GET /api/providers/:id/capacity
async function getCapacity(req, res) {
  const provider = await findProvider(req.params.id);
  res.json({ success: true, data: provider.capacity });
}

// PUT /api/providers/:id/capacity   body: { minGuests, maxGuests }
async function updateCapacity(req, res) {
  const body = requireBody(req);
  if (body.minGuests === undefined && body.maxGuests === undefined) throw bad("Send minGuests and/or maxGuests.");
  const provider = await findProvider(req.params.id);
  const next = parseCapacity(body, provider.capacity);

  const tooBig = provider.packages.filter(
    (p) => p.isActive && next.maxGuests != null && (p.maxGuests ?? p.minGuests) > next.maxGuests
  );
  if (tooBig.length) {
    throw new ApiError(
      409,
      "CAPACITY_BELOW_PACKAGE",
      `Active packages allow more guests than ${next.maxGuests}: ${tooBig.map((p) => p.name).join(", ")}. Update or deactivate them first.`
    );
  }

  provider.capacity = next;
  await provider.save();
  res.json({ success: true, message: "Capacity updated.", data: provider.capacity });
}

// POST /api/providers/:id/capacity/check   body: { date, guestCount, shift }
async function checkCapacity(req, res) {
  const body = requireBody(req);
  const date = requireDate(body.date, "date");
  if (!isPositiveInt(body.guestCount)) throw bad("guestCount must be a whole number greater than 0.");
  if (body.shift !== undefined && !SHIFT_NAMES.includes(body.shift)) {
    throw bad(`shift must be one of: ${SHIFT_NAMES.join(", ")}.`);
  }

  const provider = await findProvider(req.params.id);
  await attachBookedSlots(provider, { date }); // booked shifts count as busy (#101)
  const { minGuests, maxGuests } = provider.capacity;
  if (maxGuests == null) throw new ApiError(409, "CAPACITY_NOT_SET", "This provider has not set its guest capacity yet.");

  const reasons = [];
  if (body.guestCount < minGuests) reasons.push("GUEST_COUNT_BELOW_MINIMUM");
  if (body.guestCount > maxGuests) reasons.push("GUEST_COUNT_ABOVE_MAXIMUM");
  const day = dayAvailability(provider, date, body.shift);
  if (!day.available) reasons.push(day.reason);

  res.json({
    success: true,
    data: {
      providerId: provider._id,
      date,
      guestCount: body.guestCount,
      shift: body.shift ?? null,
      available: reasons.length === 0,
      reasons,
      capacity: { minGuests, maxGuests },
      availableShifts: day.availableShifts
    }
  });
}

// ================= Availability =================

// GET /api/providers/:id/availability?from=2026-12-01&to=2026-12-31   (default: 30 days from today in Dhaka)
// The owner and admins get everything, including blackout dates and their private reasons.
// Hosts and visitors (approved providers only, see routes) get free/busy per day and the shift times.
async function getAvailability(req, res) {
  const today = todayString();
  const from = req.query.from === undefined ? today : requireDate(req.query.from, "from", { allowPast: true });
  const to = req.query.to === undefined ? addDays(from, DEFAULT_CALENDAR_DAYS - 1) : requireDate(req.query.to, "to", { allowPast: true });
  if (to < from) throw bad("to must be on or after from.");
  if (daysBetween(from, to) + 1 > MAX_CALENDAR_DAYS) throw bad(`The range can be at most ${MAX_CALENDAR_DAYS} days.`);

  const provider = await findProvider(req.params.id);
  await attachBookedSlots(provider, { from, to }); // booked shifts count as busy (#101)
  const full = canSeeEverything(req.user, provider);
  const calendar = [];
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const day = dayAvailability(provider, date);
    calendar.push(full ? { ...publicDay(date, day), reason: day.reason ?? null } : publicDay(date, day));
  }

  if (!full) {
    const shifts = provider.shifts.map(({ name, startTime, endTime, isAvailable }) => ({ name, startTime, endTime, isAvailable }));
    return res.json({ success: true, data: { providerId: provider._id, from, to, today: todayString(), shifts, calendar } });
  }
  res.json({
    success: true,
    data: {
      providerId: provider._id,
      from,
      to,
      today: todayString(),
      shifts: provider.shifts,
      blackoutDates: provider.blackoutDates.filter((b) => b.date >= from && b.date <= to).sort((a, b) => a.date.localeCompare(b.date)),
      calendar
    }
  });
}

// POST /api/providers/:id/availability/blackout-dates   body: { date, reason }   (owner only)
// Marks a day busy. Blocking a day that is already blocked only updates its reason, so a day is
// never in the list twice: 201 when added, 200 when it was already there. Past days are refused.
async function addBlackoutDate(req, res) {
  const body = requireBody(req);
  const date = requireDate(body.date, "date");
  const reason = optionalString(body, "reason", { max: 200 }) ?? "";
  requireObjectId(req.params.id, "provider id");

  const options = { new: true, runValidators: true };
  const updateExisting = () => Provider.findOneAndUpdate(
    { _id: req.params.id, "blackoutDates.date": date },
    { $set: { "blackoutDates.$.reason": reason }, $inc: { __v: 1 } },
    options
  );
  // Each step is atomic, so two clicks at once still leave the day in the list once.
  let provider = await updateExisting();
  let added = false;
  if (!provider) {
    provider = await Provider.findOneAndUpdate(
      { _id: req.params.id, "blackoutDates.date": { $ne: date } },
      { $push: { blackoutDates: { date, reason } }, $inc: { __v: 1 } },
      options
    );
    added = Boolean(provider);
    if (!provider) provider = await updateExisting(); // another request added it a moment ago
  }
  if (!provider) await findProvider(req.params.id); // 404 if the provider does not exist

  res.status(added ? 201 : 200).json({
    success: true,
    message: added ? "Blackout date added." : "This day was already blocked; its reason was updated.",
    data: provider.blackoutDates.slice().sort((a, b) => a.date.localeCompare(b.date))
  });
}

// DELETE /api/providers/:id/availability/blackout-dates/:date   (owner only; not for past days)
async function removeBlackoutDate(req, res) {
  const date = requireDate(req.params.date, "date");
  const provider = await findProvider(req.params.id);
  const index = provider.blackoutDates.findIndex((b) => b.date === date);
  if (index === -1) throw new ApiError(404, "BLACKOUT_DATE_NOT_FOUND", `${date} is not a blackout date.`);

  provider.blackoutDates.splice(index, 1);
  await provider.save();
  res.json({ success: true, message: "Blackout date removed.", data: provider.blackoutDates });
}

// PUT /api/providers/:id/availability/shifts/:shift   body: { startTime, endTime, isAvailable }   (owner only)
// Shift times repeat every day. The end must be after the start, and shifts must not overlap.
async function updateShift(req, res) {
  const body = requireBody(req);
  const { shift: shiftName } = req.params;
  if (!SHIFT_NAMES.includes(shiftName)) {
    throw new ApiError(404, "SHIFT_NOT_FOUND", `Unknown shift. Use one of: ${SHIFT_NAMES.join(", ")}.`);
  }
  if (body.startTime === undefined && body.endTime === undefined && body.isAvailable === undefined) {
    throw bad("Send startTime, endTime and/or isAvailable.");
  }
  for (const field of ["startTime", "endTime"]) {
    if (body[field] !== undefined && (typeof body[field] !== "string" || !TIME_PATTERN.test(body[field]))) {
      throw bad(`${field} must be a 24-hour time like 18:30.`);
    }
  }
  if (body.isAvailable !== undefined && typeof body.isAvailable !== "boolean") throw bad("isAvailable must be true or false.");

  const provider = await findProvider(req.params.id);
  let shift = provider.shifts.find((s) => s.name === shiftName);
  if (!shift) {
    // Older records may be missing a shift; add it with the given values.
    provider.shifts.push({ name: shiftName, ...Provider.DEFAULT_SHIFTS.find((s) => s.name === shiftName) });
    shift = provider.shifts[provider.shifts.length - 1];
  }
  const startTime = body.startTime ?? shift.startTime;
  const endTime = body.endTime ?? shift.endTime;
  if (toMinutes(startTime) >= toMinutes(endTime)) throw bad("startTime must be before endTime.");

  const overlapping = provider.shifts.find(
    (s) => s.name !== shiftName && toMinutes(startTime) < toMinutes(s.endTime) && toMinutes(s.startTime) < toMinutes(endTime)
  );
  if (overlapping) {
    throw new ApiError(409, "SHIFT_OVERLAP", `This time overlaps the ${overlapping.name} shift (${overlapping.startTime}-${overlapping.endTime}).`);
  }

  shift.startTime = startTime;
  shift.endTime = endTime;
  if (body.isAvailable !== undefined) shift.isAvailable = body.isAvailable;
  await provider.save();
  res.json({ success: true, message: "Shift updated.", data: shift });
}

// ================= Notifications =================

// GET /api/providers/:id/notifications?unread=true
async function listNotifications(req, res) {
  const unread = parseQueryBool(req.query.unread, "unread");
  const provider = await findProvider(req.params.id);
  const data = provider.notifications
    .filter((n) => unread === undefined || n.read === !unread)
    .sort((a, b) => b.createdAt - a.createdAt);
  const unreadCount = provider.notifications.filter((n) => !n.read).length;
  res.json({ success: true, count: data.length, unreadCount, data });
}

// PUT /api/providers/:id/notifications   body: { notificationIds: [...] } or { all: true }, plus optional read (default true)
async function updateNotifications(req, res) {
  const body = requireBody(req);
  const read = body.read === undefined ? true : body.read;
  if (typeof read !== "boolean") throw bad("read must be true or false.");
  const hasIds = body.notificationIds !== undefined;
  if (body.all !== undefined && body.all !== true) throw bad("all must be true when given.");
  if (hasIds === (body.all === true)) throw bad("Send either notificationIds (a list) or all: true.");
  if (hasIds) {
    if (!Array.isArray(body.notificationIds) || !body.notificationIds.length) throw bad("notificationIds must be a non-empty list.");
    body.notificationIds.forEach((id) => requireObjectId(id, "notification id"));
  }

  const provider = await findProvider(req.params.id);
  const targets = hasIds
    ? body.notificationIds.map((id) => {
        const n = provider.notifications.id(id);
        if (!n) throw new ApiError(404, "NOTIFICATION_NOT_FOUND", `Notification ${id} not found.`);
        return n;
      })
    : provider.notifications;

  let updated = 0;
  for (const n of targets) {
    if (n.read !== read) {
      n.read = read;
      updated += 1;
    }
  }
  await provider.save();
  res.json({
    success: true,
    message: `${updated} notification(s) marked as ${read ? "read" : "unread"}.`,
    updated,
    unreadCount: provider.notifications.filter((n) => !n.read).length,
    data: targets
  });
}

function escapeRegex(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function withRevisionRetry(handler, retry = true) {
  return async (req, res) => {
    for (let attempt = 0; ; attempt++) {
      try {
        return await handler(req, res);
      } catch (error) {
        if (!(error instanceof mongoose.Error.VersionError)) throw error;
        if (!retry || attempt >= 4) {
          throw new ApiError(409, "PROVIDER_CHANGED", "Provider changed concurrently. Reload and retry.");
        }
      }
    }
  };
}

module.exports = {
  listProviderReviews,
  createProvider,
  listProviders,
  getProvider,
  getMyProvider,
  updateProvider: withRevisionRetry(updateProvider),
  submitDocument: withRevisionRetry(submitDocument, false),
  submitForReview: withRevisionRetry(submitForReview, false),
  getDocumentFile,
  addPhoto,
  removePhoto,
  listPackages,
  createPackage: withRevisionRetry(createPackage),
  updatePackage: withRevisionRetry(updatePackage),
  deactivatePackage: withRevisionRetry(deactivatePackage),
  getCapacity,
  updateCapacity: withRevisionRetry(updateCapacity),
  checkCapacity,
  getAvailability,
  addBlackoutDate,
  removeBlackoutDate: withRevisionRetry(removeBlackoutDate),
  updateShift: withRevisionRetry(updateShift),
  listNotifications,
  updateNotifications: withRevisionRetry(updateNotifications),
  // helpers reused by the admin and search controllers
  helpers: {
    bad,
    requireBody,
    optionalString,
    parseQueryInt,
    parseQueryBool,
    requireObjectId,
    requireDate,
    todayString,
    addDays,
    findProvider,
    profileView,
    publicView,
    credentialView,
    cleanFileName,
    notify,
    dayAvailability,
    escapeRegex
  }
};
