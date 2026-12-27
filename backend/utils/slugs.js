// Readable ids for addresses and for reading out over the phone. The database _id never changes
// and every record still points at it; these are only for people.
//
//   vendor profile  /vendors/radisson-blu-water-garden-dhaka   Provider.slug (+ previousSlugs)
//   booking         BK-2026-7F3K9Q                              Booking.reference
const crypto = require("crypto");

const MAX_SLUG = 60;
// Words a slug may not be, because the site uses them in its own addresses (/vendors/search…).
const RESERVED_SLUGS = new Set(["search", "new", "edit", "me", "mine", "admin", "api", "profile", "vendor", "vendors", "providers"]);
const OBJECT_ID = /^[0-9a-f]{24}$/i;

// "Bagan Bilash & Café, Dhaka" -> "bagan-bilash-and-cafe-dhaka". Letters other than a–z (Bangla,
// for one) are dropped, so an all-Bangla name gives "" and the caller falls back.
function slugify(text) {
  const slug = String(text || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (slug.length <= MAX_SLUG) return slug;
  // Cut at a word break, not in the middle of a word.
  const cut = slug.slice(0, MAX_SLUG + 1);
  const end = cut.lastIndexOf("-");
  return (end > 20 ? cut.slice(0, end) : slug.slice(0, MAX_SLUG)).replace(/-+$/, "");
}

// The slug a vendor would like: its name, then its city unless the name already says it.
// `id` is used when the name has no a–z letters at all.
function providerSlugBase({ name, city, id }) {
  const fromName = slugify(name);
  const town = slugify(city);
  let base = fromName;
  if (base && town && !`-${base}-`.includes(`-${town}-`)) base = slugify(`${fromName}-${town}`);
  if (!base) base = `vendor-${String(id || "").slice(-6) || "profile"}`;
  if (RESERVED_SLUGS.has(base) || OBJECT_ID.test(base)) base = `${base}-vendor`;
  return base;
}

// Does `slug` still fit `base` (the base itself, or the base with a number added)?
function fitsBase(slug, base) {
  if (slug === base) return true;
  return typeof slug === "string" && slug.startsWith(`${base}-`) && /^\d+$/.test(slug.slice(base.length + 1));
}

// The first of base, base-2, base-3… that no other record uses now or used before (`taken`).
function firstFreeSlug(base, taken) {
  if (!taken.has(base)) return base;
  for (let n = 2; ; n += 1) if (!taken.has(`${base}-${n}`)) return `${base}-${n}`;
}

// Does this look like a slug (as opposed to a database id)?
const isSlug = (value) => typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 80 && !OBJECT_ID.test(value);

// ---- Booking references ----
// No 0/O, 1/I/L or 5/S, so nobody misreads one over the phone.
const REFERENCE_LETTERS = "234679ACDEFGHJKMNPQRTUVWXYZ";
const REFERENCE = /^BK-\d{4}-[2-9A-Z]{6}$/;

function bookingReference(date = new Date()) {
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (const byte of bytes) code += REFERENCE_LETTERS[byte % REFERENCE_LETTERS.length];
  return `BK-${date.getUTCFullYear()}-${code}`;
}

// "bk-2026-7f3k9q" or " BK-2026-7F3K9Q " -> "BK-2026-7F3K9Q"; anything else -> null.
function readReference(value) {
  if (typeof value !== "string") return null;
  const ref = value.trim().toUpperCase();
  return REFERENCE.test(ref) ? ref : null;
}

module.exports = {
  MAX_SLUG,
  RESERVED_SLUGS,
  slugify,
  providerSlugBase,
  fitsBase,
  firstFreeSlug,
  isSlug,
  REFERENCE_LETTERS,
  bookingReference,
  readReference
};
