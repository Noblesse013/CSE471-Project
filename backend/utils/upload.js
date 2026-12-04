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
// Private files (#19, e.g. business documents): pass { privateFile: true }. The file is stored as
// Cloudinary "authenticated", so its link does not work for anyone. Save every field uploadFile
// returns, never send them to the browser, and serve the file through your own route with a login
// check, using fetchPrivateFile(savedFields). Never log or return file links.
//
// Errors (ApiError, so the API answers with JSON):
//   400 FILE_REQUIRED          no file under that field name
//   400 FILE_TYPE_NOT_ALLOWED  not one of allowedTypes
//   413 FILE_TOO_LARGE         over maxBytes
//   503 UPLOAD_UNAVAILABLE     the Cloudinary keys are not set (see .env.example)
//   502 UPLOAD_FAILED          Cloudinary refused or could not be reached
//   502 FILE_UNAVAILABLE       fetchPrivateFile could not get the file from Cloudinary
//
// Needs CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET in the environment.
const { Readable } = require("node:stream");
const { pipeline } = require("node:stream/promises");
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
 * @param {boolean} [options.privateFile]   true: store it privately (see the top of this file)
 * @returns {Promise<{ url: string, publicId: string, resourceType: string, deliveryType: string, format: string, type: string, bytes: number }>}
 *   Public files: save url and publicId. resourceType is "image" for images and "raw" for PDFs.
 *   Private files: save publicId, resourceType, deliveryType, format and type (the MIME type); url is "".
 */
async function uploadFile(file, { folder, allowedTypes = IMAGE_TYPES, maxBytes = DEFAULT_MAX_BYTES, privateFile = false } = {}) {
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
  const deliveryType = privateFile ? "authenticated" : "upload";
  let result;
  try {
    result = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder, resource_type: resourceType, overwrite: false, ...(privateFile ? { type: deliveryType } : {}) },
        (error, uploaded) => (error ? reject(error) : resolve(uploaded))
      );
      stream.end(file.buffer);
    });
  } catch (error) {
    console.error("Cloudinary upload failed:", error && error.message);
    throw new ApiError(502, "UPLOAD_FAILED", "The file could not be uploaded. Please try again.");
  }
  return {
    url: privateFile ? "" : result.secure_url,
    publicId: result.public_id,
    resourceType,
    deliveryType,
    format: result.format || "",
    type,
    bytes: file.buffer.length
  };
}

// Gets a private file from Cloudinary for your route to send on (after its own login check).
// Uses a signed download link that expires in a minute and is never returned or logged.
// Returns the fetch Response; send response.body to the browser.
async function fetchPrivateFile({ publicId, resourceType = "image", deliveryType = "authenticated", format = "" }) {
  configure();
  const link = cloudinary.utils.private_download_url(publicId, format, {
    resource_type: resourceType,
    type: deliveryType,
    expires_at: Math.floor(Date.now() / 1000) + 60
  });
  const unavailable = () => new ApiError(502, "FILE_UNAVAILABLE", "The file could not be loaded. Please try again.");
  let response;
  try {
    response = await fetch(link);
  } catch {
    console.error("Cloudinary download failed: network error");
    throw unavailable();
  }
  if (!response.ok || !response.body) {
    console.error(`Cloudinary download failed with status ${response.status}`);
    throw unavailable();
  }
  return response;
}

// Sends a private file to the browser (after the route's own login check): vendor credential
// documents (#19) and coordinator proofs (#20). `file` is the saved record: publicId, resourceType,
// deliveryType, format, mimeType and fileName. The browser gets the bytes, never a link.
async function sendPrivateFile(res, file) {
  const upstream = await fetchPrivateFile(file);
  const fileName = file.fileName || `document.${file.format || "file"}`;
  res.set({
    "Content-Type": file.mimeType || "application/octet-stream",
    "Content-Disposition": `inline; filename="${fileName.replace(/[^\x20-\x7e]|"/g, "_")}"; filename*=UTF-8''${encodeURIComponent(fileName)}`,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff"
  });
  const length = upstream.headers.get("content-length");
  if (length) res.set("Content-Length", length);
  try {
    await pipeline(Readable.fromWeb(upstream.body), res);
  } catch {
    // The download broke off half way: the headers are sent, so just close the connection.
    console.error("Private file download interrupted.");
    res.destroy();
  }
}

// Removes a file from Cloudinary. Returns false (and logs) instead of throwing when it fails,
// because the caller has usually already removed it from the database.
// Private files also need the deliveryType that uploadFile returned ("authenticated").
async function deleteFile(publicId, resourceType = "image", deliveryType = "upload") {
  if (!publicId || !isUploadConfigured()) return false;
  try {
    configure();
    const options = { resource_type: resourceType };
    if (deliveryType !== "upload") options.type = deliveryType;
    await cloudinary.uploader.destroy(publicId, options);
    return true;
  } catch (error) {
    // Never the file's id or link: business documents are personal data.
    console.error("Cloudinary delete failed:", error && error.message);
    return false;
  }
}

module.exports = {
  receiveFile,
  uploadFile,
  deleteFile,
  fetchPrivateFile,
  sendPrivateFile,
  isUploadConfigured,
  detectType,
  IMAGE_TYPES,
  DOCUMENT_TYPES,
  DEFAULT_MAX_BYTES
};
