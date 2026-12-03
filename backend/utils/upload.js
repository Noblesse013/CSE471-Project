// Shared file upload helper (#16). Files go to Cloudinary, never to the server's disk (Vercel
// cannot keep files). Used for vendor photos (#16), credential documents (#19) and invitation
// cover images (#12).
//
// In a route, two steps:
//
//   const { receiveFile, uploadFile, IMAGE_TYPES } = require("../utils/upload");
//
//   router.post("/things/:id/cover", requireLogin, receiveFile("cover"), asyncHandler(async (req, res) => {
//     const { url, publicId } = await uploadFile(req.file, { folder: "utshob/invitations", allowedTypes: IMAGE_TYPES });
//     // save { url, publicId } on your document; deleteFile(publicId) removes it from Cloudinary later
//   }));
//
// receiveFile(field) reads ONE multipart/form-data file into memory (req.file) and stops anything
// bigger than maxBytes early. uploadFile(file, options) checks the file and sends it to Cloudinary.
// The browser sends the file with FormData under the same field name.
//
// The type is decided from the file's own first bytes, not its name or the browser's claim, so a
// renamed .exe is still refused. Keep files small: Vercel refuses requests over about 4.5 MB.
//
// Errors (ApiError, so the API answers with JSON):
//   400 FILE_REQUIRED          no file under that field name
//   400 FILE_TYPE_NOT_ALLOWED  not one of allowedTypes
//   413 FILE_TOO_LARGE         over maxBytes
//   503 UPLOAD_UNAVAILABLE     the Cloudinary keys are not set (see .env.example)
//   502 UPLOAD_FAILED          Cloudinary refused or could not be reached
//
// Needs CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in the environment.
const multer = require("multer");
const { v2: cloudinary } = require("cloudinary");
const { ApiError } = require("./apiResponse");

const MB = 1024 * 1024;
const DEFAULT_MAX_BYTES = 2 * MB;

const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const DOCUMENT_TYPES = [...IMAGE_TYPES, "application/pdf"];
const TYPE_LABELS = { "image/jpeg": "JPG", "image/png": "PNG", "image/webp": "WebP", "application/pdf": "PDF" };

// The first bytes ("magic numbers") of each allowed file type.
function detectType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return "image/jpeg";
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buffer.toString("latin1", 0, 4) === "RIFF" && buffer.toString("latin1", 8, 12) === "WEBP") return "image/webp";
  if (buffer.toString("latin1", 0, 5) === "%PDF-") return "application/pdf";
  return null;
}

const sizeLabel = (bytes) => `${Math.round((bytes / MB) * 10) / 10} MB`;
const tooLarge = (maxBytes) => new ApiError(413, "FILE_TOO_LARGE", `The file is too large. The limit is ${sizeLabel(maxBytes)}.`);

function isUploadConfigured() {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

// Read at call time, so the keys can be added without code changes.
function configure() {
  if (!isUploadConfigured()) {
    throw new ApiError(503, "UPLOAD_UNAVAILABLE", "File uploads are not set up on this server yet.");
  }
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  });
}

// Middleware: puts ONE uploaded file from multipart/form-data field `field` on req.file (in memory).
function receiveFile(field, { maxBytes = DEFAULT_MAX_BYTES } = {}) {
  const parse = multer({ storage: multer.memoryStorage(), limits: { fileSize: maxBytes, files: 1 } }).single(field);
  return (req, res, next) => {
    parse(req, res, (error) => {
      if (!error) return next();
      if (error.code === "LIMIT_FILE_SIZE") return next(tooLarge(maxBytes));
      if (error instanceof multer.MulterError) {
        return next(new ApiError(400, "INVALID_UPLOAD", `Send one file in the "${field}" field.`));
      }
      next(new ApiError(400, "INVALID_UPLOAD", "The upload could not be read."));
    });
  };
}

/**
 * Checks a file and stores it in Cloudinary.
 * @param {{ buffer: Buffer, size?: number }} file  req.file from receiveFile()
 * @param {object} options
 * @param {string} options.folder          Cloudinary folder, e.g. "utshob/vendors/<id>"
 * @param {string[]} [options.allowedTypes] IMAGE_TYPES (default) or DOCUMENT_TYPES
 * @param {number} [options.maxBytes]       default 2 MB
 * @returns {Promise<{ url: string, publicId: string, resourceType: string, type: string, bytes: number }>}
 *   Save url and publicId. resourceType is "image" for images and "raw" for PDFs; pass it to deleteFile.
 */
async function uploadFile(file, { folder, allowedTypes = IMAGE_TYPES, maxBytes = DEFAULT_MAX_BYTES } = {}) {
  if (!file || !Buffer.isBuffer(file.buffer) || !file.buffer.length) {
    throw new ApiError(400, "FILE_REQUIRED", "Choose a file to upload.");
  }
  if (file.buffer.length > maxBytes) throw tooLarge(maxBytes);
  const type = detectType(file.buffer);
  if (!type || !allowedTypes.includes(type)) {
    const allowed = allowedTypes.map((t) => TYPE_LABELS[t] || t).join(", ");
    throw new ApiError(400, "FILE_TYPE_NOT_ALLOWED", `Only these file types are allowed: ${allowed}.`);
  }
  configure();

  const resourceType = type.startsWith("image/") ? "image" : "raw";
  let result;
  try {
    result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder, resource_type: resourceType, overwrite: false },
        (error, uploaded) => (error ? reject(error) : resolve(uploaded))
      );
      stream.end(file.buffer);
    });
  } catch (error) {
    console.error("Cloudinary upload failed:", error && error.message);
    throw new ApiError(502, "UPLOAD_FAILED", "The file could not be uploaded. Please try again.");
  }
  return { url: result.secure_url, publicId: result.public_id, resourceType, type, bytes: file.buffer.length };
}

// Removes a file from Cloudinary. Returns false (and logs) instead of throwing when it fails,
// because the caller has usually already removed it from the database.
async function deleteFile(publicId, resourceType = "image") {
  if (!publicId || !isUploadConfigured()) return false;
  try {
    configure();
    await cloudinary.uploader.destroy(publicId, { resource_type: resourceType });
    return true;
  } catch (error) {
    console.error(`Cloudinary delete failed for ${publicId}:`, error && error.message);
    return false;
  }
}

module.exports = {
  receiveFile,
  uploadFile,
  deleteFile,
  isUploadConfigured,
  detectType,
  IMAGE_TYPES,
  DOCUMENT_TYPES,
  DEFAULT_MAX_BYTES
};
