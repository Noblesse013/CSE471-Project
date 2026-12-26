<!-- coderabbit-ai-generated:v1 -->

<!-- coderabbit-ai-generated-section:v1:299058fac75b382a844a1775339c7cd01a6670c140313d18bd00127bac1fcf80 -->

# UTSHOB – Assignment 03 API Guide: Service Providers

**Feature:** Provider management (profiles, packages, capacity, availability, notifications), admin credential review, location search (OpenStreetMap Nominatim) and provider matching.
**Local URL:** `http://localhost:<PORT>` (your `PORT` from `.env`)

> **Authentication:** everything uses the login session (`POST /api/auth/login`). Admin review routes need a logged-in **admin** account (created with `npm run create-admin`); there are no bearer tokens any more (#20).
>
> **Vendor accounts (#16):** every provider belongs to one vendor account (`owner`). Log in with `POST /api/auth/login` (see `AUTH_API_GUIDE.md`); the session cookie is sent automatically.
> - **Change** routes (create, update, documents, packages, capacity, blackout dates, shifts, notifications): logged-in **vendor** only. Not logged in → **401** `AUTH_REQUIRED`; another role → **403** `FORBIDDEN`; a vendor who does not own `:id` → **403** `NOT_PROVIDER_OWNER`.
> - **Read** routes (profile, list, packages, capacity, capacity check, availability, search): only **bookable** providers are public (#21, see below). Others are visible only to their owner and to admins (session role `admin`); everyone else gets **404** `PROVIDER_NOT_FOUND` or does not find them in lists. Notifications are owner-only.
> - **Bookable (#21)** = `credential.status === "approved"` **and** `isActive === true` **and** the owner's `User.status === "active"`. This is one function, `isBookable()` in `middleware/providerAccess.js`, used by every read route and the search. Results are read fresh on every request; nothing caches providers (only Nominatim place lookups are cached).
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

Create an admin with `npm run create-admin` (see `scripts/createAdmin.js`) to use the review queue. Set `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY` and `CLOUDINARY_API_SECRET` (cloudinary.com → Dashboard → API Keys) to enable photo uploads; without them uploads answer **503** `UPLOAD_UNAVAILABLE`. Location search calls the public Nominatim server and needs internet access when the server runs (but never during tests).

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
├── controllers/providerAdminController.js     admin review queue: vendors + coordinators (#20)
├── controllers/coordinatorCredentialController.js  coordinator proof upload (#20)
├── controllers/notificationInboxController.js the logged-in user's notifications (#20)
├── models/CoordinatorCredential.js, VerificationLog.js, Notification.js   (#20)
├── utils/verification.js                      decideVerification + markForReview: the ONLY status changes (#20)
├── utils/notify.js                            notify(userId, message), shared in-app notifications (#20)
├── routes/api/verificationRoutes.js           /coordinator/credential, /notifications (#20)
├── controllers/providerSearchController.js    Nominatim location search + provider matching
├── routes/api/providerRoutes.js               all URLs below
├── scripts/seedProvider.js                    idempotent seed with --reset
├── utils/upload.js                            shared Cloudinary upload helper (photos, documents, covers)
├── utils/availability.js                      isAvailable + Dhaka dates: ALL availability logic (#18)
├── middleware/providerAccess.js               owner-only writes, isBookable() and bookable-only public reads (#16, #21)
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

#### Readable addresses (slugs)
Every profile has a `slug`, made by the server from its name and city: `shapla-convention-hall-dhaka`.
It is the profile's public address on the site, `/vendors/<slug>`. Rules (`utils/slugs.js`):
- lowercase a–z, 0–9 and hyphens, at most 60 characters; `&` becomes `and`; the city is added unless the name already has it;
- a name with no a–z letters (all Bangla) gets `vendor-<last 6 of the id>`; words the site uses (`search`, `new`…) get `-vendor`;
- a clash gets `-2`, `-3`…; a slug another profile used before is never handed out;
- a rename gives a new slug, and the old one is kept in `previousSlugs`, so links already shared still open;
- it is never read from the request body.

**Every `/api/providers/:id` route takes the slug (now or from before a rename) as well as the id**, in any case.
An unknown slug is `404 PROVIDER_NOT_FOUND`; something that is neither an id nor a slug is `400 INVALID_ID`.
The `_id` never changes, and bookings, packages, quotations and payments keep pointing at it.

Older records: `node scripts/assignReadableIds.js` (or `--dry-run`) fills in missing slugs and booking references once; the seed scripts do it themselves.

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
Only admins see every provider. Everyone else (visitors, hosts, vendors) gets **bookable** providers only (#21): approved, active, and with an active owner account. For them, asking for another `credentialStatus` or for `active=false` is **403**. Old requests that expected to see every provider must now log in as an admin.

#### `GET /api/providers/me` – the logged-in vendor's own profile
**200** → the full profile. **401/403** not a logged-in vendor. **404** `PROFILE_NOT_FOUND` (no profile yet: show the create page).

#### `GET /api/providers/:id` – one profile
**200**, **400** `INVALID_ID`, **404** `PROVIDER_NOT_FOUND` (also for a provider that is not bookable, unless you are its owner or an admin, #21).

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

Packages (#17). Money is always **BDT in whole taka** (integers, no decimals). The total for a host is worked out in one place, `utils/packagePrice.js` → `packageTotal(pkg, guests)`: `per_guest` = price × guests, `flat` = price. Search uses it; quotations and bookings (Module 3) must use it too, and must **copy** the price and total when a booking is made instead of reading the live package later.

#### `GET /api/providers/:id/packages` (optional `?active=true|false`)
The owner and admins see every package and can filter. Hosts and visitors see **active** packages only (`?active=false` → **403** `FORBIDDEN`); `GET /api/providers` and `GET /api/providers/:id` also leave deactivated packages out for them. A vendor that is not bookable (pending, rejected, revoked or switched off, #21) has all its packages hidden from hosts like the rest of the profile (**404**).
**200** list, **400** bad `active`, **403**, **404**.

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
`pricingType`: `per_guest` (price × guests) or `flat`. Required: `name`, `pricingType`, `price`, `inclusions`.

| Rule | |
|---|---|
| `price` | Whole taka, `0` to `10000000` (1 crore). `99.5`, `-1` or `"80000"` → **400**. |
| `minGuests` / `maxGuests` | Whole numbers ≥ 1. `maxGuests` ≥ `minGuests`, or `null` for no limit. Neither may be above the provider's `capacity.maxGuests` (**409** `PACKAGE_EXCEEDS_CAPACITY`). |
| `inclusions` | 1 to 20 short items (≤ 100 characters). Trimmed; the same item twice is kept once. |
**201** → the package. **400** invalid. **404** provider. **409** `PACKAGE_NAME_TAKEN` (case-insensitive, per provider), `PACKAGE_EXCEEDS_CAPACITY` (guest range above the provider's `capacity.maxGuests`).

#### `PUT /api/providers/:id/packages/:packageId`
Any package field(s), e.g. `{ "price": 1350 }`, `{ "isActive": false }` (switch off) or `{ "isActive": true }` (switch back on). Same rules as create, checked against the merged result. Only `{ "isActive": false }` on its own skips the checks, so an old package can always be switched off.
**200**, **400** (incl. empty body, bad `packageId`), **404** `PACKAGE_NOT_FOUND`, **409** as above.

#### `DELETE /api/providers/:id/packages/:packageId`
**Deactivates** the package (`isActive: false`); it is never removed from the database, so later quotations and bookings that point at it keep working. Same as `PUT { "isActive": false }`; calling it twice is fine.
**200** → the package. **404** `PACKAGE_NOT_FOUND`.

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

### Availability (#18)

- **Dates** are `YYYY-MM-DD` days in **Dhaka time** (UTC+6). "Today" is today in Dhaka, not the server's time zone, so a day picked at 01:00 in Dhaka is never treated as the day before. Past days can't be blocked or unblocked.
- **Shifts** (morning, afternoon, evening) repeat every day. A day is **busy** when it is blocked (a blackout date) or when the shift asked for, or every shift, is switched off.
- **All availability logic** is in `utils/availability.js`: `isAvailable(provider, date, shift)` → `true`/`false` (past and invalid dates are `false`). The calendar, the capacity check and provider search use it, and Module 3 booking must too. Bookings will be added in `dayAvailability()` there, so booked days become busy everywhere at once.
- **Who:** changes are for the owner vendor only (**401** logged out, **403** `NOT_PROVIDER_OWNER` for another vendor), pending vendors included. Hosts see the calendar of bookable vendors only (#21).

#### `GET /api/providers/:id/availability?from=2026-12-01&to=2026-12-31`
Defaults: `from` = today (Dhaka), `to` = 30 days. Max range 90 days. The **owner and admins** get the full data:
```json
{
  "success": true,
  "data": {
    "providerId": "a03b00000000000000000001",
    "from": "2026-12-01",
    "to": "2026-12-31",
    "today": "2026-12-01",
    "shifts": [{ "name": "morning", "startTime": "08:00", "endTime": "12:00", "isAvailable": true }],
    "blackoutDates": [{ "date": "2026-12-16", "reason": "Annual maintenance" }],
    "calendar": [
      { "date": "2026-12-16", "available": false, "reason": "DATE_BLACKED_OUT", "availableShifts": [] },
      { "date": "2026-12-17", "available": true, "reason": null, "availableShifts": ["morning", "afternoon", "evening"] }
    ]
  }
}
```
**Hosts and visitors** get free/busy only, with no blackout dates or reasons:
```json
{ "providerId": "…", "from": "2026-12-01", "to": "2026-12-31", "today": "2026-12-01",
  "shifts": [{ "name": "morning", "startTime": "08:00", "endTime": "12:00", "isAvailable": true }],
  "calendar": [{ "date": "2026-12-16", "available": false, "availableShifts": [] }] }
```
**400** invalid dates, `to` before `from`, range > 90 days. **404** missing, or not bookable (except for the owner and admins, #21).

#### `POST /api/providers/:id/availability/blackout-dates`
```json
{ "date": "2026-12-25", "reason": "Private event" }
```
Blocks the day. **201** → all blackout dates, sorted. If the day is already blocked, only its reason is updated: **200**, and the day is never in the list twice (also when two requests arrive at once). **400** missing/invalid/past date. **404**.

#### `DELETE /api/providers/:id/availability/blackout-dates/:date`
`DELETE /api/providers/a03b00000000000000000001/availability/blackout-dates/2026-12-25`
Unblocks the day. **200** → remaining blackout dates. **400** bad date format or a past day. **404** `BLACKOUT_DATE_NOT_FOUND`.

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

### Admin review queue (#20)

All four routes need a **logged-in admin** (session cookie from `POST /api/auth/login`; admins are made with `npm run create-admin`). Logged out → **401** `AUTH_REQUIRED`; vendor, host, donor or coordinator → **403** `FORBIDDEN`. Headers such as `x-user-role` are ignored. The queue holds **vendors and coordinators** together.

**Statuses never disagree.** The main status is `Provider.credential.status` (vendors) or the coordinator's credential `status`; `User.status` mirrors it: `approved` → `active`, `rejected` → `rejected`, anything in review → `pending`. Only `utils/verification.js` changes them:
- `decideVerification(targetUser, decision, reason, adminUser, { from })` approves or rejects (both statuses), writes a `VerificationLog` entry (admin **user id**, decision, reason, previous status, time) and notifies the person ("You are approved." / "Rejected: <reason>"). By default only `pending` can be decided; #21 passes `{ from: ["pending", "approved"] }` to reject an approved account.
- `markForReview(userId)` sets `User.status` to `pending` when someone (re)submits. Nobody can make themselves `active`.

#### `GET /api/admin/credentials?status=pending&type=all`
`status`: `pending` (default), `approved`, `rejected`, `not_submitted` (vendors only) or `all`. `type`: `all` (default), `vendor` or `coordinator`. Oldest submission first.
```json
{ "success": true, "count": 2, "data": [
  { "id": "a03b00000000000000000004", "kind": "vendor", "providerId": "a03b00000000000000000004", "name": "Elysian", "email": "hello@elysian.example.com", "category": "event_planner", "user": { "_id": "…", "name": "Elysian Owner", "email": "…", "status": "pending" }, "status": "pending", "documentsCount": 2, "submittedAt": "...", "reviewedAt": null },
  { "id": "665f…", "kind": "coordinator", "name": "Hope Orphanage", "email": "…", "coordinatorType": "orphanage", "user": { "…": "…" }, "status": "pending", "documentsCount": 1, "submittedAt": "...", "reviewedAt": null }
] }
```
Use `id` in the routes below. **400** bad `status` or `type`.

#### `GET /api/admin/credentials/:id`
`:id` is a provider id (vendor) or a coordinator credential id. **200** →
- vendor: `{ id, kind: "vendor", user, provider: { _id, name, category, email, phone, description, location, isActive, createdAt }, credential: { status, documents, missingDocuments, submittedAt, reviewedAt, reviewedBy, reviewNote, rejectionReason }, history }`
- coordinator: `{ id, kind: "coordinator", user, credential: { _id, status, proofType, document: { fileName, mimeType, bytes, uploadedAt, fileUrl }, submittedAt, reviewedAt, reviewNote, rejectionReason }, history }`

`history` lists earlier decisions, newest first: `{ decision, reason, previousStatus, decidedAt, admin: { _id, name } }`. Documents have no storage links; open them with their `fileUrl` while logged in as an admin. **400**, **404**.

#### `POST /api/admin/credentials/:id/approve`
Optional body `{ "note": "All documents verified." }`. **200** → same shape as above; both statuses become approved/active, the decision is logged and the person is notified. `reviewedBy` is the admin's user id. **403** `SELF_REVIEW` (an admin reviewing their own account). **404**. **409** `CREDENTIAL_NOT_PENDING` (already decided; if two admins decide at the same moment only one succeeds), `NOTHING_TO_REVIEW`, `NOT_REVIEWABLE`.

#### `POST /api/admin/credentials/:id/reject`
```json
{ "reason": "The trade license photo is blurry." }
```
`reason` is required, 10–1000 characters, and is shown to the person. **200**, **400**, **403**, **404**, **409** as above. A vendor who uploads corrected documents and submits (or a coordinator who uploads a new proof) is `pending` again and back in the queue.

#### `POST /api/admin/credentials/:id/revoke` (#21)
```json
{ "reason": "The food safety license was withdrawn by the authority." }
```
Takes back an **approved vendor's** approval. It uses `decideVerification(..., "rejected", reason, admin, { from: ["approved"] })`, so `credential.status` becomes `rejected` and `User.status` becomes `rejected` together; the decision is logged and the vendor is notified with the reason. The vendor is **hidden from hosts at once** (list, profile, packages, capacity, availability, search); the owner and admins still see the profile, with `credential.rejectionReason`.
To be approved again the vendor must upload documents and submit for review (`pending`), then an admin approves as usual; approving straight from `rejected` is **409** `CREDENTIAL_NOT_PENDING` (#20 rule).
**200** → same shape as approve/reject. **400** `VALIDATION_ERROR` (reason missing, not text, or not 10–1000 characters). **401**/**403** not an admin. **404** no such id. **409** `NOT_APPROVED` (the vendor is not approved, e.g. already revoked), `NOT_REVOCABLE` (a coordinator), `CREDENTIAL_NOT_PENDING` (another admin changed it at the same moment).
> Module 3: bookings must call `isBookable()` before accepting one (see the comment in `middleware/providerAccess.js`). A revoked vendor may already have future bookings; Module 3 should tell those hosts.

### Coordinator proof (#20)

Coordinators (orphanage or outreach) upload **one** proof document: the orphanage's registration or a letter from the organization. It is stored privately like vendor documents (PDF/JPG/PNG checked from the bytes, max 4 MB, no link ever returned). Only coordinators can upload (**401** logged out, **403** other roles).

#### `GET /api/coordinator/credential`
The coordinator's own proof: `{ _id, status, proofType, document, submittedAt, reviewedAt, reviewNote, rejectionReason }`. Before uploading: `status: "not_submitted"`, `document: null`.

#### `POST /api/coordinator/credential`
`multipart/form-data` with `proofType` (`orphanage_registration` or `organization_letter`) and the file in `file`. Uploading sends it to the admin queue: the proof and the account become `pending`. Uploading again replaces the file (the old one is deleted) and sends it back to review, also after an approval or a rejection. **201** first upload, **200** replaced. **400** `VALIDATION_ERROR`, `FILE_TYPE_NOT_ALLOWED`, `FILE_REQUIRED`. **409** `CREDENTIAL_CHANGED` (an admin decided at the same moment; try again). **413**, **502**, **503** as for uploads.

#### `GET /api/coordinator/credential/:id/file`
Streams the file to the coordinator it belongs to or to an admin. **401** logged out, **403** anyone else, **404**.

### In-app notifications (#20)

`utils/notify.js` → `notify(userId, message)` creates one notification for a user. Reuse it anywhere (e.g. #14).

#### `GET /api/notifications?unread=true`
The logged-in user's own notifications, newest first, at most 50: `{ success, count, unreadCount, data: [ { _id, user, message, read, createdAt } ] }`. **401** logged out.

#### `PUT /api/notifications/read`
`{ "ids": ["…"] }` or `{ "all": true }`. Marks the user's own notifications read (ids of other people's are ignored). **200** → `{ updated, unreadCount }`. **400** neither/both or bad ids.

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
Public browse search (no login; used by the `/vendors` page). For a host planning one event, use [`GET /api/search/event-providers`](#get-apisearchevent-providers) below. Only **bookable** providers are matched (#21, `isBookable()`), read fresh on every search. The endpoint is called only on explicit submit (no typeahead/autocomplete). All filters are optional:

| Query | Meaning |
|---|---|
| `location` | Place name to geocode with Nominatim (Bangladesh). Adds `location` to the response and `distanceKm` to each result. Cached/throttled like `/api/locations/search`. |
| `date` | `YYYY-MM-DD`, not in the past. Excludes blackout dates and providers with no open shift. |
| `shift` | `morning`/`afternoon`/`evening`; needs `date`. That shift must be open. |
| `guestCount` | Must fit the provider's `minGuests`–`maxGuests`. Also picks which packages fit. (`guests` is also accepted.) |
| `budget` | Needs `guestCount`. At least one package's estimated total must be ≤ budget. |
| `category` | One category (`venue`, `restaurant`, `caterer`, `event_planner`) or comma-separated categories. Omit to search all categories. |
| `outsideCatering` | `true` = the customer brings their own caterer: venues/restaurants that don't allow it are excluded, and their outside-catering fee is added to every estimate. Caterers and planners are unaffected. |
| `preferences` | JSON object of ranking signals, e.g. `{"halal":true,"parking":true}`. Supported keys: `outsideCatering`, `halal`, `vegetarian`, `vegan`, `outdoor`, `parking`, `ac`, `airConditioning`, `wifi` (`ac`/`airConditioning` are aliases, scored once). `outsideCatering` is a hard rule (structured field). Other keys have no Provider schema field and use whole-word/phrase text matching over existing provider text (`name`, `description`, `location*`, package name/description/inclusions) as a weak positive signal only; negated phrases (`no/not/without ...`) and missing words do not match. |
| `area` | Text matched against location area, city or address (case-insensitive). |

Only providers with an **approved** credential and `isActive: true` are ever returned. Estimates: `per_guest` = price × guests (or × the package's `minGuests` when no guest count is given), `flat` = price. Results are grouped by category, capped at **10 per category** (send `limit`, 1 to 50, for more), and sorted within each category by `matchScore` desc, then `distanceKm`, then `lowestEstimate`, then name.

`GET /api/search/providers?location=Gulshan&category=venue&date=2026-12-20&guestCount=200&budget=300000&outsideCatering=true&preferences=%7B%22halal%22%3Atrue%7D`
```json
{
  "success": true,
  "count": 1,
  "location": { "lat": 23.7925, "lon": 90.4078, "displayName": "Gulshan, Dhaka, Bangladesh" },
  "criteria": {
    "location": "Gulshan",
    "date": "2026-12-20",
    "shift": null,
    "guestCount": 200,
    "budget": 300000,
    "category": "venue",
    "outsideCatering": true,
    "preferences": { "outsideCatering": true, "halal": true },
    "area": null
  },
  "results": {
    "venue": [
      {
        "_id": "a03b00000000000000000001",
        "name": "Grand Hall",
        "category": "venue",
        "distanceKm": 0.4,
        "matchScore": 0,
        "matchedPreferences": [],
        "availableShifts": ["morning", "afternoon", "evening"],
        "outsideCateringFee": 15000,
        "lowestEstimate": 165000,
        "matchingPackages": [
          { "_id": "a03b00000000000000000101", "name": "Silver Hall Package", "pricingType": "flat", "price": 150000, "minGuests": 100, "maxGuests": 400, "estimatedTotal": 165000 }
        ]
      }
    ]
  },
  "noMatchReasons": {},
  "data": [ "...flat list of the same results..." ]
}
```
Each result also includes `description`, `phone`, `location`, `capacity`, and `outsideCatering`.
When a category has no matches, the response is still **200** with an empty list for that category and a reason:
```json
{
  "success": true,
  "count": 0,
  "results": { "venue": [] },
  "noMatchReasons": { "venue": ["OVER_BUDGET"] }
}
```
Possible reasons: `NO_MATCHING_PROVIDERS`, `OUTSIDE_CATERING_NOT_ALLOWED`, `CAPACITY_TOO_SMALL`, `UNAVAILABLE_ON_DATE`, `OVER_BUDGET`.
Preference matching: `outsideCatering` uses the structured Provider field (`outsideCatering.allowed`, hosting categories only). `halal`, `vegetarian`, `vegan`, `outdoor`, `parking`, `ac`/`airConditioning`, `wifi` have no structured Provider field; they match whole words/phrases in existing vendor text only (weak positive signal), ignore negated mentions (`no/not/without ...`), and never treat a missing word as proof for `false`.
**400** for invalid filters, bad `preferences`, `budget` without `guestCount`, or `shift` without `date`. `location` uses the same 502 geocoder errors as `/api/locations/search`.

#### `GET /api/search/event-providers`
Host-only search for one event (#98). Same matching, ranking, 10-per-category cap and response shape as `/api/search/providers`, with these differences:

- **Login:** a logged-in `host` only. **401** `AUTH_REQUIRED` when logged out, **403** `FORBIDDEN` for any other role.
- **Rate limit:** 30 searches a minute per host, then **429** `TOO_MANY_SEARCHES` (in memory, resets on restart). Nominatim itself is still throttled to 1 request a second and cached.
- **Required:** `location` (2–200 characters), `date` (`YYYY-MM-DD`, not in the past), `guestCount` (whole number > 0; the `guests` alias is not accepted here) and `budget` (number > 0). Each missing or invalid field is a **400** `VALIDATION_ERROR` whose message starts with the field name, e.g. `"guestCount is required (a whole number greater than 0)."`. They are checked in that order (one error per response) before Nominatim is called.
- **Optional:** `category`, `preferences`, `outsideCatering`, `shift`, `area` (as above) and `radiusKm` (number > 0, default **25**).
- **Location not found:** when Nominatim finds no place, **404** `LOCATION_NOT_FOUND` (instead of `location: null`).
- **Radius:** providers farther than `radiusKm` from the found location, or with no coordinates, are left out with the reason `OUT_OF_RANGE` in `noMatchReasons`.
- `criteria` also has `radiusKm`. `location` is always set.

`GET /api/search/event-providers?location=Gulshan&date=2026-12-20&guestCount=100&budget=300000&radiusKm=5`
```json
{
  "success": true,
  "count": 2,
  "location": { "lat": 23.7925, "lon": 90.4078, "displayName": "Gulshan, Dhaka, Bangladesh" },
  "criteria": { "location": "Gulshan", "date": "2026-12-20", "guestCount": 100, "budget": 300000, "radiusKm": 5, "...": "..." },
  "results": { "venue": [ { "name": "Grand Hall", "distanceKm": 0, "...": "..." } ], "restaurant": [ "..." ], "caterer": [], "event_planner": [] },
  "noMatchReasons": { "caterer": ["OUT_OF_RANGE"], "event_planner": ["NO_MATCHING_PROVIDERS"] },
  "data": [ "..." ]
}
```
```json
{ "success": false, "error": { "code": "LOCATION_NOT_FOUND", "message": "No place matching \"Nowhereville\" was found in Bangladesh. Try a more specific place, e.g. \"Gulshan, Dhaka\"." } }
```
Possible reasons here: those of `/api/search/providers` plus `OUT_OF_RANGE`.

---

## 6. Error codes

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Missing/invalid body, params or query |
| 400 | `INVALID_ID` | Malformed provider/package/notification id |
| 400 | `MALFORMED_JSON` | Body is not valid JSON |
| 401 | `AUTH_REQUIRED` | Not logged in |
| 403 | `FORBIDDEN` | Logged in with a role that may not do this (e.g. a vendor on an admin route) |
| 403 | `SELF_REVIEW` | An admin tried to review their own account |
| 409 | `PROVIDER_CHANGED` | Concurrent modification; reload and retry |
| 404 | `PROVIDER_NOT_FOUND`, `PACKAGE_NOT_FOUND`, `BLACKOUT_DATE_NOT_FOUND`, `SHIFT_NOT_FOUND`, `NOTIFICATION_NOT_FOUND` | Not found |
| 404 | `ROUTE_NOT_FOUND` | Unknown `/api` URL |
| 409 | `PROVIDER_EMAIL_TAKEN` | Email already used by another provider |
| 409 | `PACKAGE_NAME_TAKEN` | Provider already has a package with that name |
| 409 | `PACKAGE_EXCEEDS_CAPACITY` | Package guest range above provider capacity |
| 409 | `CAPACITY_BELOW_PACKAGE` | New max capacity below an active package |
| 409 | `CAPACITY_NOT_SET` | Capacity check before `maxGuests` is set |
| 409 | `SHIFT_OVERLAP` | Shift times overlap another shift |
| 409 | `CREDENTIAL_ALREADY_APPROVED`, `CREDENTIAL_ALREADY_PENDING` | Submitting for review when already approved or waiting |
| 409 | `MISSING_DOCUMENTS` | Submitting before all required documents are uploaded |
| 404 | `DOCUMENT_NOT_FOUND`, `DOCUMENT_FILE_UNAVAILABLE` | No such document, or an older link-only document |
| 400/413 | `FILE_REQUIRED`, `FILE_TYPE_NOT_ALLOWED`, `INVALID_UPLOAD` / `FILE_TOO_LARGE` | Upload problems |
| 502/503 | `UPLOAD_FAILED`, `FILE_UNAVAILABLE` / `UPLOAD_UNAVAILABLE` | Cloudinary failed / keys not set |
| 409 | `CREDENTIAL_NOT_PENDING` | Approve/reject a credential that is not pending (or another admin decided first) |
| 409 | `NOTHING_TO_REVIEW`, `NOT_REVIEWABLE` | No documents sent yet / not a vendor or coordinator account |
| 409 | `CREDENTIAL_CHANGED` | A coordinator's new proof and an admin decision at the same moment |
| 404 | `LOCATION_NOT_FOUND` | Event search: Nominatim found no place for `location` |
| 429 | `TOO_MANY_SEARCHES` | Event search: more than 30 searches a minute by one host |
| 502 | `GEOCODER_UNAVAILABLE`, `GEOCODER_ERROR` | Nominatim unreachable or returned an error |
| 500 | `INTERNAL_ERROR` | Unexpected server error |

## 7. Tests

```powershell
npm test                                                    # every test file (existing + provider)
node --test --test-concurrency=1 tests/provider.test.js    # only this feature
```

`tests/provider.test.js` uses `node:test`, a temporary `mongodb-memory-server` database and real HTTP calls to the app. Before each test it clears the `providers`, coordinator credential, notification and verification log collections and reruns the seed. The admin is a real account made with `createAdmin()` and logged in with a session. Server-side `fetch` is replaced with a stub that throws, so the tests can never reach Nominatim or any other site; location tests install their own fake Nominatim responses.

Covered: seed idempotency and reset; every endpoint's success, 400, 404 and 409 paths; admin-only review (401/403, self-review blocked); vendors and coordinators in one queue; User.status always matching the credential; the decision log (admin id); notifications; credential state transitions (pending → approved/rejected → resubmit); simultaneous approve/reject and simultaneous blackout-date adds; capacity/package consistency; shift overlap; Nominatim request shape, caching and failures; matching by date, shift, guests, budget, category, area and outside-catering rules; the host-only event search (401/403, required fields, `LOCATION_NOT_FOUND`, `radiusKm` and `OUT_OF_RANGE`, the 30-a-minute limit).


<!-- /coderabbit-ai-generated:v1 -->