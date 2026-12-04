const { test, beforeEach, afterEach, describe } = require("node:test");
const assert = require("node:assert/strict");
const { v2: cloudinary } = require("cloudinary");

const { uploadFile, deleteFile, fetchPrivateFile, detectType, isUploadConfigured, IMAGE_TYPES, DOCUMENT_TYPES, DEFAULT_MAX_BYTES } = require("../utils/upload");

// Tiny files that start with each type's real first bytes.
const pad = (head, size = 64) => Buffer.concat([Buffer.from(head), Buffer.alloc(Math.max(0, size - head.length))]);
const FILES = {
  jpg: pad([0xff, 0xd8, 0xff, 0xe0]),
  png: pad([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  webp: pad([...Buffer.from("RIFF"), 0, 0, 0, 0, ...Buffer.from("WEBP")]),
  pdf: pad([...Buffer.from("%PDF-1.7\n")]),
  gif: pad([...Buffer.from("GIF89a")]),
  text: pad([...Buffer.from("just some text, renamed to photo.jpg")])
};
const KEYS = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];

// Tests never call Cloudinary: upload_stream and destroy are replaced and record their calls.
const realUploader = { ...cloudinary.uploader };
const savedEnv = {};
let uploads;
let destroyed;
let failUpload;

beforeEach(() => {
  uploads = [];
  destroyed = [];
  failUpload = false;
  for (const key of KEYS) {
    savedEnv[key] = process.env[key];
    process.env[key] = `test-${key.toLowerCase()}`;
  }
  cloudinary.uploader.upload_stream = (options, callback) => ({
    end(buffer) {
      uploads.push({ options, bytes: buffer.length });
      setImmediate(() => (failUpload
        ? callback(new Error("Cloudinary is down"))
        : callback(null, { secure_url: `https://res.cloudinary.com/demo/${options.folder}/x${uploads.length}`, public_id: `${options.folder}/x${uploads.length}` })));
    }
  });
  cloudinary.uploader.destroy = async (publicId, options) => {
    destroyed.push({ publicId, options });
    return { result: "ok" };
  };
});

afterEach(() => {
  Object.assign(cloudinary.uploader, realUploader);
  for (const key of KEYS) {
    if (savedEnv[key] === undefined) delete process.env[key];
    else process.env[key] = savedEnv[key];
  }
});

async function rejectsWith(promise, status, code) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.status, status);
    assert.equal(error.code, code);
    return true;
  });
}

describe("detectType", () => {
  test("reads the type from the file's first bytes", () => {
    assert.equal(detectType(FILES.jpg), "image/jpeg");
    assert.equal(detectType(FILES.png), "image/png");
    assert.equal(detectType(FILES.webp), "image/webp");
    assert.equal(detectType(FILES.pdf), "application/pdf");
    assert.equal(detectType(FILES.gif), null);
    assert.equal(detectType(FILES.text), null);
    assert.equal(detectType(Buffer.alloc(0)), null);
    assert.equal(detectType("not a buffer"), null);
  });
});

describe("uploadFile", () => {
  test("uploads JPG, PNG and WebP images and returns url and publicId", async () => {
    for (const kind of ["jpg", "png", "webp"]) {
      const result = await uploadFile({ buffer: FILES[kind] }, { folder: "utshob/test" });
      assert.match(result.url, /^https:\/\/res\.cloudinary\.com\//);
      assert.match(result.publicId, /^utshob\/test\//);
      assert.equal(result.resourceType, "image");
    }
    assert.equal(uploads.length, 3);
    assert.deepEqual(uploads[0].options, { folder: "utshob/test", resource_type: "image", overwrite: false });
  });

  test("checks the file before anything is sent to Cloudinary", async () => {
    await rejectsWith(uploadFile(undefined, { folder: "f" }), 400, "FILE_REQUIRED");
    await rejectsWith(uploadFile({ buffer: Buffer.alloc(0) }, { folder: "f" }), 400, "FILE_REQUIRED");
    await rejectsWith(uploadFile({ buffer: FILES.gif }, { folder: "f" }), 400, "FILE_TYPE_NOT_ALLOWED");
    // A text file called photo.jpg with the browser saying image/jpeg is still refused.
    await rejectsWith(uploadFile({ buffer: FILES.text, mimetype: "image/jpeg", originalname: "photo.jpg" }, { folder: "f" }), 400, "FILE_TYPE_NOT_ALLOWED");
    await rejectsWith(uploadFile({ buffer: FILES.pdf }, { folder: "f", allowedTypes: IMAGE_TYPES }), 400, "FILE_TYPE_NOT_ALLOWED");
    await rejectsWith(uploadFile({ buffer: pad([0xff, 0xd8, 0xff], DEFAULT_MAX_BYTES + 1) }, { folder: "f" }), 413, "FILE_TOO_LARGE");
    await rejectsWith(uploadFile({ buffer: FILES.png }, { folder: "f", maxBytes: 10 }), 413, "FILE_TOO_LARGE");
    assert.equal(uploads.length, 0);
  });

  test("the default limit is 2 MB; a file of exactly 2 MB is accepted", async () => {
    assert.equal(DEFAULT_MAX_BYTES, 2 * 1024 * 1024);
    await uploadFile({ buffer: pad([0xff, 0xd8, 0xff], DEFAULT_MAX_BYTES) }, { folder: "f" });
    assert.equal(uploads.length, 1);
  });

  test("DOCUMENT_TYPES also allows PDF, stored as a raw file", async () => {
    const result = await uploadFile({ buffer: FILES.pdf }, { folder: "utshob/docs", allowedTypes: DOCUMENT_TYPES });
    assert.equal(result.resourceType, "raw");
    assert.equal(result.type, "application/pdf");
    assert.equal(uploads[0].options.resource_type, "raw");
  });

  test("503 without the Cloudinary keys, 502 when Cloudinary fails", async () => {
    delete process.env.CLOUDINARY_API_SECRET;
    assert.equal(isUploadConfigured(), false);
    await rejectsWith(uploadFile({ buffer: FILES.jpg }, { folder: "f" }), 503, "UPLOAD_UNAVAILABLE");
    assert.equal(uploads.length, 0);

    process.env.CLOUDINARY_API_SECRET = "secret";
    failUpload = true;
    await rejectsWith(uploadFile({ buffer: FILES.jpg }, { folder: "f" }), 502, "UPLOAD_FAILED");
  });
});

describe("private files (#19)", () => {
  const realFetch = globalThis.fetch;
  const realError = console.error;
  let logged;
  beforeEach(() => {
    logged = [];
    console.error = (...args) => logged.push(args.join(" "));
  });
  afterEach(() => {
    globalThis.fetch = realFetch;
    console.error = realError;
  });

  test("privateFile stores the file as authenticated and returns no link", async () => {
    const result = await uploadFile({ buffer: FILES.pdf }, { folder: "utshob/credentials/1", allowedTypes: DOCUMENT_TYPES, privateFile: true });
    assert.deepEqual(uploads[0].options, { folder: "utshob/credentials/1", resource_type: "raw", overwrite: false, type: "authenticated" });
    assert.equal(result.url, "");
    assert.equal(result.deliveryType, "authenticated");
    assert.equal(result.resourceType, "raw");
  });

  test("fetchPrivateFile downloads through a signed link that expires within a minute", async () => {
    const asked = [];
    globalThis.fetch = async (url) => {
      asked.push(new URL(url));
      return new Response("file bytes", { status: 200 });
    };
    const res = await fetchPrivateFile({ publicId: "utshob/credentials/1/f1", resourceType: "raw", deliveryType: "authenticated" });
    assert.equal(await res.text(), "file bytes");
    const url = asked[0];
    assert.equal(url.hostname, "api.cloudinary.com");
    assert.equal(url.pathname, "/v1_1/test-cloudinary_cloud_name/raw/download");
    assert.equal(url.searchParams.get("type"), "authenticated");
    assert.ok(url.searchParams.get("signature"));
    const expires = Number(url.searchParams.get("expires_at"));
    assert.ok(expires > Date.now() / 1000 && expires <= Date.now() / 1000 + 61);
  });

  test("fetchPrivateFile: 502 when Cloudinary fails, 503 without keys, and never logs the link", async () => {
    globalThis.fetch = async () => new Response("no", { status: 404 });
    await rejectsWith(fetchPrivateFile({ publicId: "utshob/credentials/1/f1" }), 502, "FILE_UNAVAILABLE");
    globalThis.fetch = async () => { throw new Error("offline"); };
    await rejectsWith(fetchPrivateFile({ publicId: "utshob/credentials/1/f1" }), 502, "FILE_UNAVAILABLE");
    assert.equal(logged.length, 2);
    assert.ok(logged.every((line) => !/https?:|signature|utshob\/credentials/.test(line)), logged.join(" | "));

    delete process.env.CLOUDINARY_CLOUD_NAME;
    await rejectsWith(fetchPrivateFile({ publicId: "x" }), 503, "UPLOAD_UNAVAILABLE");
  });

  test("deleteFile passes the delivery type for private files", async () => {
    await deleteFile("utshob/credentials/1/f1", "raw", "authenticated");
    assert.deepEqual(destroyed, [{ publicId: "utshob/credentials/1/f1", options: { resource_type: "raw", type: "authenticated" } }]);
  });
});

describe("deleteFile", () => {
  test("removes the file from Cloudinary with its resource type", async () => {
    assert.equal(await deleteFile("utshob/test/x1"), true);
    assert.equal(await deleteFile("utshob/docs/x2", "raw"), true);
    assert.deepEqual(destroyed, [
      { publicId: "utshob/test/x1", options: { resource_type: "image" } },
      { publicId: "utshob/docs/x2", options: { resource_type: "raw" } }
    ]);
  });

  test("returns false instead of throwing when it cannot delete", async () => {
    assert.equal(await deleteFile(""), false);
    cloudinary.uploader.destroy = async () => { throw new Error("down"); };
    assert.equal(await deleteFile("utshob/test/x1"), false);
    delete process.env.CLOUDINARY_CLOUD_NAME;
    assert.equal(await deleteFile("utshob/test/x1"), false);
  });
});
