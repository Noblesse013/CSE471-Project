<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:299058fac75b382a844a1775339c7cd01a6670c140313d18bd00127bac1fcf80 -->

# UTSHOB – Assignment 03 API Guide: Service Providers

**Feature:** Provider management (profiles, packages, capacity, availability, notifications), admin credential review, location search (OpenStreetMap Nominatim) and provider matching.
**Local URL:** `http://localhost:<PORT>` (your `PORT` from `.env`)

> **Authentication:** Admin credential routes require a verified bearer token configured by the server operator (see below). Use HTTPS when transmitting bearer tokens.
>
> **Vendor accounts (#16):** every provider belongs to one vendor account (`owner`). Log in with `POST /api/auth/login` (see `AUTH_API_GUIDE.md`); the session cookie is sent automatically.
> - **Change** routes (create, update, documents, packages, capacity, blackout dates, shifts, notifications): logged-in **vendor** only. Not logged in → **401** `AUTH_REQUIRED`; another role → **403** `FORBIDDEN`; a vendor who does not own `:id` → **403** `NOT_PROVIDER_OWNER`.
> - **Read** routes (profile, list, packages, capacity, capacity check, availability): approved providers are public. Unapproved ones are visible only to their owner and to admins (session role `admin`); others get **404** `PROVIDER_NOT_FOUND`. Notifications are owner-only.
> - Hosts and visitors see `credential` as `{ status }` only, with no `owner` or `unreadNotifications`.
> - Approval is `credential.status`. A vendor can never set it; editing the profile does not reset it.

---

## 1. Setup and run

From the `backend` folder:

```powershell
npm install
Copy-Item .env.example .env   # only if you have no .env yet; then fill in MONGODB_URI and PORT
npm test                      # all tests, in-memory MongoDB, never Atlas, never the internet
npm run seed:provider         # adds the 4 sample providers if they are missing
npm start
```

Configure `AUTH_PRINCIPALS` to enable administrator access. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` (cloudinary.com → Dashboard → API Keys) to enable photo uploads; without them uploads answer **503** `UPLOAD_UNAVAILABLE`. Location search calls the public Nominatim server and needs internet access when the server runs (but never during tests).

## 2. Seeding and resetting

| Command | What it does |
|---|---|
| `npm run seed:provider` | Inserts the 4 sample providers and their vendor accounts **only if they are missing**. Existing records are left unchanged. |
| `npm run seed:provider:reset` | Puts **only** those 4 providers and their vendor accounts back to their starting state (packages, blackout dates, shifts, notifications, credential). |

- Every seeded provider has a fixed `_id` built from the prefix `a03b` and a `seedKey` starting with `a03-provider-`.
- The seed never drops collections, never runs on server start and never touches providers it did not create (for example ones made with `POST /api/providers`).
- Blackout dates are set relative to the day you seed (today + 10 and today + 14).
- Each provider is owned by a seeded vendor account (`_id` `a03b…0011` to `…0014`) that logs in with the **provider's email** and `SEED_USER_PASSWORD` (default in `AUTH_API_GUIDE.md`). Its `status` is `active` for approved providers and `pending` for Elysian.
- Providers created before #16 have no `owner` and fail validation when saved. Delete them, or give each an `owner` (a vendor user's `_id`).

| Provider | `_id` | Category | Credential | Notes |
|---|---|---|---|---|
| Grand Hall | `a03b00000000000000000001` | venue | approved | Gulshan, 100–800 guests, allows outside catering (fee 15,000), blackout on today + 10 |
| Spice Garden | `a03b00000000000000000002` | restaurant | approved | Banani, 20–150 guests, no outside catering, morning shift closed |
| Shahi Dawat | `a03b00000000000000000003` | caterer | approved | Lalbagh, 50–1500 guests, blackout on today + 14 |
| Elysian | `a03b00000000000000000004` | event_planner | **pending** | Dhanmondi, 2 documents waiting for review |

Package ids: Grand Hall Silver `a03b00000000000000000101`, Gold `…0102`; Spice Garden Family `…0201`, Corporate `…0202`; Shahi Dawat Kacchi `…0301`, Mughlai `…0302`; Elysian Full Planning `…0401`.

## 3. File structure

```text
backend/
├── models/Provider.js                         one model; packages, blackoutDates, shifts, notifications, credential embedded
├── controllers/providerController.js          profiles, documents, packages, capacity, availability, notifications
├── controllers/providerAdminController.js     authenticated role check + credential review
├── controllers/providerSearchController.js    Nominatim location search + provider matching
├── routes/api/providerRoutes.js               all URLs below
├── scripts/seedProvider.js                    idempotent seed with --reset
├── utils/upload.js                            shared Cloudinary upload helper (photos, documents, covers)
├── middleware/providerAccess.js               owner-only writes, approved-only public reads (#16)
└── tests/provider.test.js                     logs in as the seeded vendors
```

## 4. Response format

Same as the rest of the API:

```json
{ "success": true, "data": { } }                       // one item
{ "success": true, "count": 2, "data": [ ] }           // lists
{ "success": true, "message": "Package created.", "data": { } }   // 201 on create
{ "success": false, "error": { "code": "PACKAGE_NOT_FOUND", "message": "Package not found." } }
```

Dates for availability are calendar days as text: `"YYYY-MM-DD"`. Shift times are 24-hour `"HH:MM"`. Shift names are `morning`, `afternoon`, `evening`. Categories are `venue`, `restaurant`, `caterer`, `event_planner`.

---

## 5. Endpoints

### Profiles

#### `POST /api/providers` – create a provider (logged-in vendor without a profile)
```json
{
  "name": "Lakeview Convention",
  "category": "venue",
  "email": "info@lakeview.example.com",
  "phone": "+8801711000099",
  "description": "Lakeside hall",
  "location": { "address": "Uttara Sector 7", "area": "Uttara", "city": "Dhaka", "lat": 23.87, "lon": 90.39 },
  "capacity": { "minGuests": 50, "maxGuests": 500 },
  "outsideCatering": { "allowed": true, "fee": 10000 }
}
```
Required: `name`, `category`. `email` (the contact email) defaults to the vendor's login email. `owner` is the logged-in vendor; `owner`, `credential` and `photos` in the body are ignored. New providers get the 3 default shifts, credential status `not_submitted` and a welcome notification. Only `venue`/`restaurant` may set `outsideCatering.allowed: true`.
**201** → the profile. **400** invalid input. **401/403** not a logged-in vendor. **409** `PROFILE_EXISTS` (one profile per vendor account), `PROVIDER_EMAIL_TAKEN`.

Profiles never include the `notifications` list; they include `unreadNotifications` (a number) instead.

#### `GET /api/providers` – list
Optional query: `category`, `credentialStatus` (`not_submitted|pending|approved|rejected`), `city` (exact, case-insensitive), `active` (`true|false`).
`GET /api/providers?category=venue&credentialStatus=approved` → `{ success, count, data: [...] }`. **400** for invalid filter values.
Only admins see providers that are not approved; for everyone else the list is approved providers only, and asking for another `credentialStatus` is **403**.

#### `GET /api/providers/me` – the logged-in vendor's own profile
**200** → the full profile. **401/403** not a logged-in vendor. **404** `PROFILE_NOT_FOUND` (no profile yet: show the create page).

#### `GET /api/providers/:id` – one profile
**200**, **400** `INVALID_ID`, **404** `PROVIDER_NOT_FOUND` (also for an unapproved provider you do not own).

#### `PUT /api/providers/:id` – update profile (owner only)
Allowed fields: `name`, `description`, `email`, `phone`, `location` (merged, so you can send only `{ "area": "Gulshan 2" }`), `outsideCatering` (merged), `isActive`.
```json
{ "name": "Grand Hall Gulshan", "outsideCatering": { "fee": 20000 } }
```
Sending `capacity`, `packages`, `shifts`, `blackoutDates`, `notifications`, `credential`, `photos`, `owner` or `category` returns **400** and names the right endpoint. Unknown fields and an empty body are **400**. **404** missing provider. **409** `PROVIDER_EMAIL_TAKEN`.

### Business documents (#19, private)

Documents are stored **privately** in Cloudinary (delivery type `authenticated`): their storage link does not work for anyone. The API never returns `url` or `publicId`. Each document is returned as:
```json
{ "_id": "…", "type": "trade_license", "fileName": "license.pdf", "mimeType": "application/pdf", "bytes": 182044, "uploadedAt": "…", "fileUrl": "/api/providers/:id/documents/:documentId/file" }
```
`fileUrl` is `null` for older documents that were only submitted as links (re-upload them). The credential also has `missingDocuments`: the required types not uploaded yet. Required: `trade_license`, `tax_certificate`, `food_safety_license`. Hosts and visitors only ever see `credential.status`.

#### `POST /api/providers/:id/documents` – upload or replace one document (owner only)
`multipart/form-data` with the field **`type`** (`trade_license`, `national_id`, `tax_certificate`, `food_safety_license`, `venue_permit`, `other`) and one file in the field **`file`**: PDF, JPG or PNG, decided from the file's bytes (a program renamed `.pdf` is refused), at most **4 MB** (checked on the server; Vercel refuses requests over about 4.5 MB).
One document per type: uploading a type again **replaces** it and deletes the old file from Cloudinary.
Status: if the credential is `approved`, changing a document sends it back to **`pending`** (re-review, with a notification). Otherwise the status does not change until "Submit for review". `User.status` is never changed here.
**201** uploaded / **200** replaced → the credential. **400** `VALIDATION_ERROR` (type), `FILE_REQUIRED`, `FILE_TYPE_NOT_ALLOWED`, `INVALID_UPLOAD`. **409** `PROVIDER_CHANGED` (an admin reviewed it at the same moment; the new file is deleted). **413** `FILE_TOO_LARGE`. **502** `UPLOAD_FAILED`. **503** `UPLOAD_UNAVAILABLE`.

#### `POST /api/providers/:id/documents/submit` – submit for review (owner only)
No body. Needs all required documents. `not_submitted`/`rejected` → `pending`, `submittedAt` = now, the rejection reason is cleared, and the vendor gets a notification. `User.status` is not changed (only the admin's decision in #20 changes it).
**200** → the credential. **409** `MISSING_DOCUMENTS`, `CREDENTIAL_ALREADY_PENDING`, `CREDENTIAL_ALREADY_APPROVED`.

#### `GET /api/providers/:id/documents/:documentId/file` – open a document (owner vendor or admin)
Streams the file from Cloudinary through the API (a signed download link that expires within a minute is used on the server and never sent or logged). Headers: the file's `Content-Type`, `Content-Disposition: inline`, `Cache-Control: private, no-store`, `X-Content-Type-Options: nosniff`.
Not logged in → **401**. Host, another vendor → **403** `NOT_PROVIDER_OWNER`. **400** bad id. **404** `DOCUMENT_NOT_FOUND`, `DOCUMENT_FILE_UNAVAILABLE` (an older link-only document). **502** `FILE_UNAVAILABLE`.

### Photos (owner only)

Files are stored in Cloudinary through the shared helper `utils/upload.js` (see the comment at its top to reuse it). Photos appear in every profile as `photos: [{ _id, url, publicId }]`.

#### `POST /api/providers/:id/photos` – add one photo
`multipart/form-data` with one file in the field **`photo`**: JPG, PNG or WebP (decided from the file's bytes, not its name), at most **2 MB**. A profile has at most **6** photos.
**201** → the photo list. **400** `FILE_REQUIRED`, `FILE_TYPE_NOT_ALLOWED`, `INVALID_UPLOAD` (wrong field or several files). **409** `TOO_MANY_PHOTOS`. **413** `FILE_TOO_LARGE`. **502** `UPLOAD_FAILED`. **503** `UPLOAD_UNAVAILABLE`.

#### `DELETE /api/providers/:id/photos/:photoId`
Removes it from the profile and from Cloudinary. **200** → the remaining photos. **404** `PHOTO_NOT_FOUND`.

### Packages

#### `GET /api/providers/:id/packages` (optional `?active=true|false`)
**200** list, **400** bad `active`, **404**.

#### `POST /api/providers/:id/packages`
```json
{
  "name": "Platinum Reception",
  "description": "Premium setup",
  "pricingType": "per_guest",
  "price": 1800,
  "minGuests": 300,
  "maxGuests": 800,
  "inclusions": ["Live music", "Dinner buffet"],
  "isActive": true
}
```
`pricingType`: `per_guest` (price × guests) or `flat`. Required: `name`, `pricingType`, `price > 0`.
**201** → the package. **400** invalid. **404** provider. **409** `PACKAGE_NAME_TAKEN` (case-insensitive, per provider), `PACKAGE_EXCEEDS_CAPACITY` (guest range above the provider's `capacity.maxGuests`).

#### `PUT /api/providers/:id/packages/:packageId`
Any package field(s), e.g. `{ "price": 1350 }` or `{ "isActive": false }`. Same rules as create, checked against the merged result.
**200**, **400** (incl. empty body, bad `packageId`), **404** `PACKAGE_NOT_FOUND`, **409** as above.

#### `DELETE /api/providers/:id/packages/:packageId`
**200** → the removed package. **404** `PACKAGE_NOT_FOUND` (also when deleting twice).

### Capacity

#### `GET /api/providers/:id/capacity`
```json
{ "success": true, "data": { "minGuests": 100, "maxGuests": 800 } }
```

#### `PUT /api/providers/:id/capacity`
```json
{ "minGuests": 60, "maxGuests": 2000 }
```
Either or both. **200**. **400** non-integers, `minGuests > maxGuests`, empty body. **404**. **409** `CAPACITY_BELOW_PACKAGE` if an active package allows more guests than the new maximum (deactivate or edit it first).

#### `POST /api/providers/:id/capacity/check`
```json
{ "date": "2026-12-20", "guestCount": 300, "shift": "evening" }
```
`shift` is optional (without it, any open shift counts). Response:
```json
{
  "success": true,
  "data": {
    "providerId": "a03b00000000000000000001",
    "date": "2026-12-20",
    "guestCount": 300,
    "shift": "evening",
    "available": true,
    "reasons": [],
    "capacity": { "minGuests": 100, "maxGuests": 800 },
    "availableShifts": ["evening"]
  }
}
```
Possible `reasons`: `GUEST_COUNT_BELOW_MINIMUM`, `GUEST_COUNT_ABOVE_MAXIMUM`, `DATE_BLACKED_OUT`, `SHIFT_UNAVAILABLE`, `NO_SHIFT_AVAILABLE`.
**400** past/invalid date, `guestCount` not a positive integer, unknown shift. **404**. **409** `CAPACITY_NOT_SET` (provider has no `maxGuests` yet).

### Availability

#### `GET /api/providers/:id/availability?from=2026-12-01&to=2026-12-31`
Defaults: `from` = today, `to` = 30 days. Max range 90 days.
```json
{
  "success": true,
  "data": {
    "providerId": "a03b00000000000000000001",
    "from": "2026-12-01",
    "to": "2026-12-31",
    "shifts": [{ "name": "morning", "startTime": "08:00", "endTime": "12:00", "isAvailable": true }],
    "blackoutDates": [{ "date": "2026-12-16", "reason": "Annual maintenance" }],
    "calendar": [
      { "date": "2026-12-16", "available": false, "reason": "DATE_BLACKED_OUT", "availableShifts": [] },
      { "date": "2026-12-17", "available": true, "reason": null, "availableShifts": ["morning", "afternoon", "evening"] }
    ]
  }
}
```
**400** invalid dates, `to` before `from`, range > 90 days. **404**.

#### `POST /api/providers/:id/availability/blackout-dates`
```json
{ "date": "2026-12-25", "reason": "Private event" }
```
**201** → all blackout dates, sorted. **400** missing/invalid/past date. **404**. **409** `BLACKOUT_DATE_EXISTS`. Two identical requests at the same time add the date only once.

#### `DELETE /api/providers/:id/availability/blackout-dates/:date`
`DELETE /api/providers/a03b00000000000000000001/availability/blackout-dates/2026-12-25`
**200** → remaining blackout dates. **400** bad date format. **404** `BLACKOUT_DATE_NOT_FOUND`.

#### `PUT /api/providers/:id/availability/shifts/:shift`
```json
{ "startTime": "18:00", "endTime": "23:30", "isAvailable": false }
```
Any of the three fields. **200** → the shift. **400** bad time format, `startTime >= endTime`, non-boolean `isAvailable`, empty body. **404** `SHIFT_NOT_FOUND` (not morning/afternoon/evening) or missing provider. **409** `SHIFT_OVERLAP` with another shift.

### Notifications

Created automatically: welcome on sign-up, documents submitted/resubmitted, credential approved, credential rejected (with the reason). The newest 100 are kept.

#### `GET /api/providers/:id/notifications` (optional `?unread=true|false`)
```json
{ "success": true, "count": 2, "unreadCount": 1, "data": [ { "_id": "...", "type": "credential", "title": "You are verified", "message": "...", "read": false, "createdAt": "..." } ] }
```
Newest first. **400** bad `unread`. **404**.

#### `PUT /api/providers/:id/notifications`
```json
{ "notificationIds": ["a03b00000000000000001102"] }
{ "all": true }
{ "notificationIds": ["a03b00000000000000001101"], "read": false }
```
Send exactly one of `notificationIds` or `all: true`. `read` defaults to `true`.
**200** → `{ success, message, updated, unreadCount, data }`. **400** neither/both, invalid ids, non-boolean `read`. **404** `NOTIFICATION_NOT_FOUND` (id not owned by this provider).

### Admin credential review

Every admin route requires **`Authorization: Bearer <token>`**. Missing, unknown or expired tokens return **401** `AUTH_REQUIRED`; authenticated non-admin principals receive **403** `ADMIN_ONLY`. Both `x-user-role` and `x-user-name` are ignored. The server-configured principal `id` is stored as `reviewedBy`.

The trusted principal registry is the server environment variable `AUTH_PRINCIPALS`, a JSON array of `{ "tokenHash": "<64 lowercase hex characters>", "id": "<reviewer identity, 1–100 characters>", "role": "admin", "expiresAt": "<ISO timestamp>" }`. Supported roles are `admin` and `provider`. An absent registry denies all tokens; malformed configuration returns **503** `AUTH_UNAVAILABLE`. Keep this configuration under operator control, never populate it from request data.

Provision each token offline using `crypto.randomBytes(32).toString("base64url")` in Node, store its SHA-256 hex digest as `tokenHash`, and securely deliver the original token to its principal. Set an explicit expiry. Remove an entry to revoke it or replace its hash to rotate it. Tokens are opaque credentials, not self-asserted role claims; there is no public issuance endpoint. Never commit actual tokens. Postman uses the local `adminToken` variable.

#### `GET /api/admin/credentials?status=pending`
`status`: `pending` (default), `approved`, `rejected`, `not_submitted` or `all`. Oldest submission first.
```json
{ "success": true, "count": 1, "data": [ { "providerId": "a03b00000000000000000004", "name": "Elysian", "category": "event_planner", "email": "hello@elysian.example.com", "status": "pending", "documentsCount": 2, "submittedAt": "...", "reviewedAt": null } ] }
```
**400** bad status.

#### `GET /api/admin/credentials/:providerId`
**200** → `{ provider: { _id, name, category, email, phone, location, isActive }, credential: { status, documents, missingDocuments, submittedAt, reviewedAt, reviewedBy, reviewNote, rejectionReason } }`. Documents have no links; open them with their `fileUrl` while logged in as an admin (session). **400**, **404**.

#### `POST /api/admin/credentials/:providerId/approve`
Optional body `{ "note": "All documents verified." }`.
**200** → same shape as above, status `approved`; the provider is notified. **404**. **409** `CREDENTIAL_NOT_PENDING` (already approved/rejected, or nothing submitted). If two admins review at the same moment only one succeeds.

#### `POST /api/admin/credentials/:providerId/reject`
```json
{ "reason": "The trade license photo is blurry." }
```
`reason` is required, 10–1000 characters. **200**, **400**, **404**, **409** `CREDENTIAL_NOT_PENDING`. The provider can replace documents and submit them again, which puts it back in the pending queue.

### Location search

#### `GET /api/locations/search?q=Gulshan&limit=5&country=bd`
Looks up places with OpenStreetMap Nominatim. `q` 2–200 chars (required), `limit` 1–10 (default 5), `country` 2-letter code (default `bd`). Results are cached in memory for 10 minutes (`"source": "cache"`). Cache hits return before reserving a slot. A shared process-wide queue spaces actual outbound starts by at least one second, including after errors; queued time does not consume the five-second fetch timeout. The identifying `User-Agent` is retained. Run one geocoding worker: multiple server processes require a shared external limiter before scaling this endpoint.
```json
{
  "success": true,
  "count": 1,
  "source": "nominatim",
  "data": [
    {
      "displayName": "Gulshan, Dhaka, Bangladesh",
      "lat": 23.7925, "lon": 90.4078,
      "type": "suburb", "osmType": "relation", "osmId": 123,
      "location": { "address": "Gulshan, Dhaka, Bangladesh", "area": "Gulshan", "city": "Dhaka", "lat": 23.7925, "lon": 90.4078 }
    }
  ]
}
```
`location` has the same shape as a provider's `location`, so the frontend can send it straight to `POST`/`PUT /api/providers`. No matches → `count: 0`.
**400** invalid query. **502** `GEOCODER_UNAVAILABLE` (network/timeout after 5 s) or `GEOCODER_ERROR` (Nominatim returned an error, e.g. 429).

### Provider matching

#### `GET /api/search/providers`
All filters are optional:

| Query | Meaning |
|---|---|
| `date` | `YYYY-MM-DD`, not in the past. Excludes blackout dates and providers with no open shift. |
| `shift` | `morning`/`afternoon`/`evening`; needs `date`. That shift must be open. |
| `guests` | Must fit the provider's `minGuests`–`maxGuests`. Also picks which packages fit. |
| `budget` | Needs `guests`. At least one package's estimated total must be ≤ budget. |
| `category` | `venue`, `restaurant`, `caterer`, `event_planner`. |
| `outsideCatering` | `true` = the customer brings their own caterer: venues/restaurants that don't allow it are excluded, and their outside-catering fee is added to every estimate. Caterers and planners are unaffected. |
| `area` | Text matched against location area, city or address (case-insensitive). |

Only providers with an **approved** credential and `isActive: true` are ever returned. Estimates: `per_guest` = price × guests (or × the package's `minGuests` when no guest count is given), `flat` = price. Results are sorted by `lowestEstimate` (cheapest first; providers without an estimate last).

`GET /api/search/providers?date=2026-12-20&guests=200&budget=300000&outsideCatering=true`
```json
{
  "success": true,
  "count": 2,
  "criteria": { "date": "2026-12-20", "shift": null, "guests": 200, "budget": 300000, "category": null, "outsideCatering": true, "area": null },
  "data": [
    {
      "_id": "a03b00000000000000000003", "name": "Shahi Dawat", "category": "caterer",
      "availableShifts": ["morning", "afternoon", "evening"],
      "outsideCateringFee": 0, "lowestEstimate": 110000,
      "matchingPackages": [
        { "_id": "a03b00000000000000000301", "name": "Kacchi Biryani Feast", "pricingType": "per_guest", "price": 550, "minGuests": 50, "maxGuests": 1500, "estimatedTotal": 110000 },
        { "_id": "a03b00000000000000000302", "name": "Royal Mughlai Buffet", "pricingType": "per_guest", "price": 950, "minGuests": 100, "maxGuests": 1500, "estimatedTotal": 190000 }
      ]
    },
    { "_id": "a03b00000000000000000001", "name": "Grand Hall", "category": "venue", "outsideCateringFee": 15000, "lowestEstimate": 165000, "matchingPackages": [ "…" ] }
  ]
}
```
(Each result also has `description`, `phone`, `location`, `capacity`, `outsideCatering`.) Spice Garden is excluded because it refuses outside caterers; Elysian because it is not approved.
**400** for any invalid filter, `budget` without `guests`, or `shift` without `date`. No matches is **200** with `count: 0`.

---

## 6. Error codes

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Missing/invalid body, params or query |
| 400 | `INVALID_ID` | Malformed provider/package/notification id |
| 400 | `MALFORMED_JSON` | Body is not valid JSON |
| 401 | `AUTH_REQUIRED` | Missing, invalid or expired bearer token |
| 403 | `ADMIN_ONLY` | Authenticated principal is not an administrator |
| 503 | `AUTH_UNAVAILABLE` | Malformed authentication configuration |
| 409 | `PROVIDER_CHANGED` | Concurrent modification; reload and retry |
| 404 | `PROVIDER_NOT_FOUND`, `PACKAGE_NOT_FOUND`, `BLACKOUT_DATE_NOT_FOUND`, `SHIFT_NOT_FOUND`, `NOTIFICATION_NOT_FOUND` | Not found |
| 404 | `ROUTE_NOT_FOUND` | Unknown `/api` URL |
| 409 | `PROVIDER_EMAIL_TAKEN` | Email already used by another provider |
| 409 | `PACKAGE_NAME_TAKEN` | Provider already has a package with that name |
| 409 | `PACKAGE_EXCEEDS_CAPACITY` | Package guest range above provider capacity |
| 409 | `CAPACITY_BELOW_PACKAGE` | New max capacity below an active package |
| 409 | `CAPACITY_NOT_SET` | Capacity check before `maxGuests` is set |
| 409 | `BLACKOUT_DATE_EXISTS` | Date already blacked out |
| 409 | `SHIFT_OVERLAP` | Shift times overlap another shift |
| 409 | `CREDENTIAL_ALREADY_APPROVED`, `CREDENTIAL_ALREADY_PENDING` | Submitting for review when already approved or waiting |
| 409 | `MISSING_DOCUMENTS` | Submitting before all required documents are uploaded |
| 404 | `DOCUMENT_NOT_FOUND`, `DOCUMENT_FILE_UNAVAILABLE` | No such document, or an older link-only document |
| 400/413 | `FILE_REQUIRED`, `FILE_TYPE_NOT_ALLOWED`, `INVALID_UPLOAD` / `FILE_TOO_LARGE` | Upload problems |
| 502/503 | `UPLOAD_FAILED`, `FILE_UNAVAILABLE` / `UPLOAD_UNAVAILABLE` | Cloudinary failed / keys not set |
| 409 | `CREDENTIAL_NOT_PENDING` | Approve/reject a credential that is not pending |
| 502 | `GEOCODER_UNAVAILABLE`, `GEOCODER_ERROR` | Nominatim unreachable or returned an error |
| 500 | `INTERNAL_ERROR` | Unexpected server error |

## 7. Tests

```powershell
npm test                                                    # every test file (existing + provider)
node --test --test-concurrency=1 tests/provider.test.js    # only this feature
```

`tests/provider.test.js` uses `node:test`, a temporary `mongodb-memory-server` database and real HTTP calls to the app. Before each test it clears only the `providers` collection and reruns the seed. Server-side `fetch` is replaced with a stub that throws, so the tests can never reach Nominatim or any other site; location tests install their own fake Nominatim responses.

Covered: seed idempotency and reset; every endpoint's success, 400, 404 and 409 paths; bearer authentication and administrator role enforcement; credential state transitions (pending → approved/rejected → resubmit); simultaneous approve/reject and simultaneous blackout-date adds; capacity/package consistency; shift overlap; Nominatim request shape, caching and failures; matching by date, shift, guests, budget, category, area and outside-catering rules.


<!-- /coderabbit-ai-generated:v1 -->