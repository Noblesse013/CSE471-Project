# Quotations, bookings and reviews API (#101)

Module 3: hosts compare provider quotations, book verified providers and review completed
bookings. This file grows with each phase. **Phase A (quotations and revisions)** is described below.

All responses use the usual envelope: `{ "success": true, "data": ... }` or
`{ "success": false, "error": { "code", "message" } }`. Dates are Dhaka days (`YYYY-MM-DD`).
Prices are whole taka (BDT).

## Quotations

A host asks a bookable vendor (approved, active, active owner) for a price for one of their events.
The vendor answers with **version 1**. When the host asks for a revision, the vendor's next answer is
**version 2**, and so on. Versions are never edited or removed. The host approves one version, which
locks the quotation. Quotations are never deleted.

### Statuses and allowed transitions

| From | To | Who |
| --- | --- | --- |
| `requested` | `quoted` | vendor (sends version 1) |
| `requested` | `rejected` | vendor (declines) |
| `requested` | `withdrawn` | host |
| `quoted` | `revision_requested` | host |
| `quoted` | `approved` | host (latest version only) |
| `quoted` | `rejected` | host |
| `quoted` | `withdrawn` | host |
| `quoted` | `expired` | system, once `validUntil` has passed (Dhaka day) |
| `revision_requested` | `quoted` | vendor (sends the next version) |
| `revision_requested` | `rejected` | vendor (declines) |
| `revision_requested` | `withdrawn` | host |

`approved`, `rejected`, `expired` and `withdrawn` are final. Any other move answers
`409 INVALID_TRANSITION`. If two requests change the same quotation at once, one wins and the other
gets `409 QUOTATION_CHANGED`.

Every change adds an entry to `history`: `action`, `from`, `to`, `actor` (user), `actorRole`
(`host`, `vendor`, `system`), `version`, `note`, `at`. History is append-only.

### Endpoints

| Method and path | Who | What |
| --- | --- | --- |
| `POST /api/quotations` | host | Request a quotation |
| `GET /api/quotations` | host, vendor, admin | List: hosts see their own, vendors their provider's, admins all |
| `GET /api/quotations/:id` | host, vendor, admin | One quotation (404 if it isn't yours) |
| `POST /api/quotations/:id/quote` | vendor (owner of the provider) | Send version 1 or the next revision |
| `POST /api/quotations/:id/revision-request` | host | Ask for a revision |
| `POST /api/quotations/:id/approve` | host | Approve a version |
| `POST /api/quotations/:id/reject` | host or vendor | Vendor declines a request/revision; host rejects a quote |
| `POST /api/quotations/:id/withdraw` | host | Withdraw the request |

Logged out: `401`. Wrong role: `403`. Admins can read but not change (`403`).

#### `POST /api/quotations`

```json
{ "eventId": "...", "providerId": "...", "packageId": "... (optional)", "date": "2026-12-20", "shift": "evening", "guestCount": 200, "notes": "optional" }
```

- The event must be the host's own (otherwise `404 EVENT_NOT_FOUND`) and not completed or cancelled (`409 EVENT_LOCKED`).
- The provider must be bookable (`409 VENDOR_NOT_BOOKABLE`), free on that day and shift
  (`409 PROVIDER_NOT_AVAILABLE`), and take that many guests (`409 GUESTS_OUT_OF_RANGE`).
- With a package, its details and estimated total (`packageTotal`) are copied onto the quotation.
- One open quotation (`requested`, `quoted`, `revision_requested`) per event and provider: `409 QUOTATION_ALREADY_OPEN`.
- The host never sends a price.

#### `GET /api/quotations?event=&category=&status=`

With `event`, the host's list is sorted by the latest price, cheapest first. Quotations without a
quote yet come last. Use `category` (`venue`, `restaurant`, `caterer`, `event_planner`) to compare
one kind of vendor.

#### `POST /api/quotations/:id/quote`

```json
{ "price": 80000, "inclusions": ["Hall", "Decor"], "validUntil": "2026-12-10", "note": "optional" }
```

`price` is whole taka. `validUntil` is a Dhaka day from today up to the event day.

#### `POST /api/quotations/:id/revision-request`

`{ "note": "Can you include lighting?" }` (note required).

#### `POST /api/quotations/:id/approve`

`{ "version": 2 }`. Only the latest version, while it is still valid
(`409 NOT_LATEST_VERSION` otherwise), and only while the vendor is still bookable.

#### `POST /api/quotations/:id/reject` and `/withdraw`

`{ "reason": "optional" }`.

### Notifications

The other side gets a bell notification (and Telegram, if linked) when a quotation is requested,
quoted or revised, a revision is requested, a version is approved, or it is rejected or withdrawn.
A failed notification never fails the action.

### What the quotation looks like

```json
{
  "id": "...", "status": "quoted", "date": "2026-12-20", "shift": "evening", "guestCount": 200,
  "event": { "id": "...", "title": "Rafi Wedding", "eventDate": "..." },
  "provider": { "id": "...", "name": "Grand Hall", "category": "venue" },
  "package": { "id": "...", "name": "Gold", "pricingType": "per_guest", "price": 400, "estimate": 80000 },
  "currentVersion": 1, "validUntil": "2026-12-10",
  "latest": { "version": 1, "price": 80000, "inclusions": ["Hall"], "validUntil": "2026-12-10", "note": "", "requestNote": "" },
  "revisions": [ ... ], "approvedVersion": null, "history": [ ... ]
}
```

Phase B (bookings) creates a booking from an `approved` quotation, using `revisions[approvedVersion - 1].price`.
