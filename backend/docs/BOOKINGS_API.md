# Quotations, bookings and reviews API (#101)

Module 3: hosts compare provider quotations, book verified providers and review completed
bookings. This file grows with each phase: **Phase A (quotations and revisions)** and
**Phase B (bookings)** are described below.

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

## Bookings

A host books a bookable provider for one of their events, either from an **approved quotation** (price,
day, shift and guests all come from it, the price from the approved version) or **straight from a
package** (price = package total for the guest count, `packageTotal`). The browser never sends a price.
Bookings are never deleted.

### Statuses and allowed transitions

| From | To | Who | History action |
| --- | --- | --- | --- |
| `pending` | `confirmed` | vendor | `confirmed` |
| `pending` | `cancelled` | vendor (declines, reason required) | `declined` |
| `pending` | `cancelled` | host or vendor (reason required) | `cancelled` |
| `confirmed` | `cancelled` | host or vendor (reason required) | `cancelled` |
| `confirmed` | `completed` | host or vendor, only after the booking day (Dhaka) | `completed` |

`cancelled` and `completed` are final. Any other move answers `409 INVALID_TRANSITION`; two requests
at once: one wins, the other gets `409 BOOKING_CHANGED`. Every change appends to `history`
(`action`, `from`, `to`, `actor`, `actorRole`, `note`, `at`). A cancellation also saves
`cancellation: { by, role, reason, at }`.

### No double booking

A venue or restaurant holds one event per day and shift. While a booking of one is `pending` or
`confirmed` it has `holdsSlot: true`, and a partial unique index on `{ provider, date, shift }`
makes a second one impossible, also for simultaneous requests (`409 SLOT_TAKEN`). Cancelling or
completing frees the slot. Caterers and event planners can take several bookings per shift.

Booked shifts count as busy everywhere availability is checked (the provider calendar, the
capacity check, provider search, quotation requests and bookings): callers attach the provider's
active bookings with `attachBookedSlots`, and `dayAvailability` / `isAvailable` answer `BOOKED`.

An approved quotation can have only one active booking (`409 QUOTATION_ALREADY_BOOKED`).

### Endpoints

| Method and path | Who | What |
| --- | --- | --- |
| `POST /api/bookings` | host | Book (see below) |
| `GET /api/bookings?status=&event=` | host, vendor, admin | List: hosts their own, vendors their provider's, admins all |
| `GET /api/bookings/:id` | host, vendor, admin | One booking (404 if it isn't yours) |
| `POST /api/bookings/:id/confirm` | vendor | Confirm a pending booking |
| `POST /api/bookings/:id/decline` | vendor | `{ reason }`: decline a pending booking |
| `POST /api/bookings/:id/cancel` | host or vendor | `{ reason }`: cancel a pending or confirmed booking |
| `POST /api/bookings/:id/complete` | host or vendor | Complete a confirmed booking after its day |

Logged out: `401`. Wrong role (including admins on actions): `403`.

#### `POST /api/bookings`

From an approved quotation: `{ "quotationId": "..." }` (only the host's own, `404` otherwise;
`409 QUOTATION_NOT_APPROVED` if it isn't approved).

Straight from a package:

```json
{ "eventId": "...", "providerId": "...", "packageId": "...", "date": "2026-12-20", "shift": "evening", "guestCount": 150, "notes": "optional" }
```

Both check: the event is the host's own and not completed or cancelled (`404` / `409 EVENT_LOCKED`),
the provider is bookable (`409 VENDOR_NOT_BOOKABLE`), the guests fit its capacity and the package
(`409 GUESTS_OUT_OF_RANGE`), the day hasn't passed (`409 DATE_PASSED`), and the day and shift are
free (`409 PROVIDER_NOT_AVAILABLE` for blackout days and switched-off shifts, `409 SLOT_TAKEN` when booked).

### Notifications

The vendor hears about a new booking and a host's cancellation; the host hears about a
confirmation, a decline and a vendor's cancellation. A failed notification never fails the action.

### What the booking looks like

`reference` is the booking's readable code, `BK-<year>-<6 characters>` (no 0/O, 1/I/L or 5/S), set when the
booking is made and never changed. Every `/api/bookings/:id` route takes it as well as the id, in any case
(`GET /api/bookings/BK-2026-7F3K9Q`), with the same access rules. `provider.slug` is the vendor's profile address.

```json
{
  "id": "...", "reference": "BK-2026-7F3K9Q", "status": "confirmed", "date": "2026-12-20", "shift": "evening", "guestCount": 200, "price": 85000,
  "event": { "id": "...", "title": "Rafi Wedding" }, "provider": { "id": "...", "name": "Grand Hall", "category": "venue" },
  "quotation": "...", "quotationVersion": 2, "package": null,
  "confirmedAt": "...", "completedAt": null, "cancellation": null, "history": [ ... ]
}
```

## Deposits (Phase C)

`POST /api/bookings/:id/deposit` (host, own booking, empty body) opens the shared SSLCOMMERZ checkout
(purpose `booking_deposit`) and answers `201 { url, tranId, amountBdt }`.

- Amount: `DEPOSIT_PERCENT` (20) of the booked price in whole taka, worked out on the server (`depositFor` in `utils/bookings.js`).
- Only `pending` or `confirmed` bookings without a deposit: else `409 BOOKING_NOT_ACTIVE` or `409 DEPOSIT_ALREADY_PAID`.
- Recorded only by the paid step after SSLCOMMERZ validation (`utils/bookingDepositPayments.js`). Repeated or simultaneous callbacks record it once; one payment records at most one deposit (unique `deposit.tranId`).
- A payment for a booking that is no longer active, or a second deposit, stays `paid` with `fulfillmentError` for review.
- The view adds `deposit: { amountBdt, paidAt, balanceDue }` (or `null`) and `depositDue`. The price never changes. History gets a `deposit_paid` entry.

## Reviews (Phase D)

- `POST /api/bookings/:id/review` (host of a `completed` booking) `{ rating: 1-5 whole, comment?: ≤1000 }`. One per booking (`409 ALREADY_REVIEWED`); not completed → `409 BOOKING_NOT_COMPLETED`. Never deleted.
- `GET /api/bookings/:id/review`: the booking's host, vendor or an admin → the review or `null`.
- `GET /api/providers/:id/reviews`: anyone who may see the profile → `{ rating: { average, count }, reviews }`. `GET /api/providers/:id` adds `rating`.
