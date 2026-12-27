# UTSHOB – CSE471 Assignment 03 API Guide (Events & Finance)

**Student:** Tareq Sujat · **ID:** 22201813 · **Group:** 08 · **Section:** 03
**Features:** (1) Event Planning: events, invitations, RSVPs, food plan · (2) Event Expenses & Contributions
**Local URL:** `http://localhost:1813`

> **Security notice:** There is no login yet, so these endpoints are for local coursework only. Anyone who can reach the server can call them. A public version would need user login, role checks (only an event's organizers may edit it), rate limiting and HTTPS.

---

## 1. Setup and run

Run these from the `backend` folder:

```powershell
npm install
# Only if you do not have a .env yet:
Copy-Item .env.example .env   # then fill in MONGODB_URI and set PORT=1813
npm test                      # automated tests (in-memory database, never Atlas)
npm run seed:event            # adds sample events, expenses and contributions
npm start                     # http://localhost:1813
```

No new environment variables are needed. This feature uses the existing `PORT` and `MONGODB_URI`.

| Command | What it does |
|---|---|
| `npm test` | Runs every test file, including `tests/event.test.js` (28 tests), against a temporary in-memory MongoDB. Never touches Atlas. |
| `npm run seed:event` | Inserts the sample records **only if they are missing**. Existing records are left unchanged. |
| `npm run seed:event:reset` | Puts **only** this seed's records back to their starting state, so the Postman collection can be run again. |

### Seeding rules
- Every seeded record has a fixed `_id` starting with `a03a` and a `seedKey` starting with `a03-event-`.
- The seed never drops collections, never runs on server start, and never touches teammates' records.
- `--reset` also removes expenses and contributions that API testing added **to the seeded events**. This follows the same approach as `seed:assignment:reset`. Events you created yourself, and anything linked to them, are never touched.

### Seeded events (ids used by Postman)

| Postman variable | Id | Event | Use it for |
|---|---|---|---|
| `publishedEventId` | `a03a00000000000000000001` | Rafi & Nabila Wedding Reception: published, RSVPs open, 150 guests | RSVPs, food plan, expenses, balances, contributions |
| `draftEventId` | `a03a00000000000000000002` | Ayaan's 5th Birthday Party: draft, no invitation | edit, invitation, publish |
| `completedEventId` | `a03a00000000000000000003` | Annual Iftar Mahfil: completed, over budget | "locked" 409s |
| `cancelledEventId` | `a03a00000000000000000004` | Team Picnic at Puthia: cancelled | "cancelled" 409s |
| `pastEventId` | `a03a00000000000000000005` | Winter Pitha Utsob: published, held yesterday, RSVPs closed | mark completed |
| `pledgedContributionId` | `a03a00000000000000000301` | Jamal Hossain, BDT 50,000 cash pledge on the wedding | mark received |
| `receivedContributionId` | `a03a00000000000000000302` | Rahman Sweets & Bakery sponsorship, already received | 409 on update |

---

## 2. Files

```text
backend/
├── models/
│   ├── Event.js                     event, menu, invitation, RSVPs, change history
│   ├── Expense.js                   one shared expense and how it is split
│   └── Contribution.js              cash / in-kind / sponsorship pledges and receipts
├── controllers/
│   ├── eventController.js           Feature 1 (APIs 1-9)
│   └── eventFinanceController.js    Feature 2 (APIs 10-15)
├── utils/eventHelpers.js            input checks shared by both controllers
├── routes/api/eventRoutes.js        all URLs, mounted at /api/events
├── scripts/seedEvent.js             sample data
├── tests/event.test.js              automated tests
├── postman/EVENT.postman_collection.json, EVENT_Local.postman_environment.json
└── docs/EVENT_API_GUIDE.md          this guide
```

**Shared files touched (lines added only):**
- `routes/api/index.js`: one `require` and one `router.use("/events", eventRoutes)`.
- `package.json`: the `seed:event` and `seed:event:reset` scripts.

**Request flow:** Postman → `eventRoutes.js` → controller (validation and rules) → Mongoose model → JSON. Errors are thrown as `ApiError` and turned into JSON by the shared `middleware/apiErrors.js`.

---

## 3. Response format

Responses use the team's shared format:

```json
{ "success": true, "data": { ... } }
{ "success": true, "count": 4, "data": [ ... ] }
{ "success": false, "error": { "code": "EVENT_LOCKED", "message": "This event is completed and can no longer be changed." } }
```

Some responses add one extra top-level summary next to `data`. For example, `budget` on expense calls and `pledgeCheck` when a pledge is received. This follows the same idea as `quantityCheck` in the deliveries API.

---

## 4. Endpoints

POST, PUT and PATCH requests need the header `Content-Type: application/json`. Every URL starts with `http://localhost:1813/api/events`.

**Login and ownership (#9).** Every endpoint needs a logged-in `host` account (`POST /api/auth/login`; see `AUTH_API_GUIDE.md`), except #7, because guests RSVP without an account.
- Logged out: `401 AUTH_REQUIRED`. Other roles (vendor, donor, coordinator, admin): `403 FORBIDDEN`.
- The creator becomes the event's `owner`. The owner can't be set in the request body.
- `GET /` lists only your own events.
- Every `/:id` endpoint (except RSVPs) works only for the event's owner. Another host gets `404 EVENT_NOT_FOUND`, the same as for a missing event, so other people's events stay hidden.
- Who may manage an event is decided in one place: `canManageEvent(user, event)` in `utils/eventHelpers.js`.
- The seeded events belong to the demo host `event.host@example.com`. The password is `SEED_USER_PASSWORD`, or `password123` if it isn't set.

| # | Method | URL | Purpose | Statuses |
|---|---|---|---|---|
| 1 | POST | `/` | Create an event (starts as `draft`). Refused when the plan's active event limit is reached (#70). | 201, 400, 403 |
| 1b | GET | `/active-limit` | `{ used, limit, plan, canCreate }`: the host's active events and how many their plan allows (#70) | 200, 401, 403 |
| 2 | GET | `/?when=upcoming\|past&status=&division=&eventType=&q=` | Your events (the dashboard). `when=upcoming` lists from now on, soonest first. `when=past` lists events already held, most recent first. `upcoming=true` still works as the old name for `when=upcoming`. | 200, 400, 401 |
| 3 | GET | `/:id` | One event with its RSVP summary and dietary summary | 200, 400, 404 |
| 4 | PATCH | `/:id` | Edit details, reschedule, change guests, budget or menu | 200, 400, 403, 404, 409 |
| 4b | DELETE | `/:id` | Optional body `{ reason }`. A **draft with no RSVPs** is deleted with its expenses and contributions (`deleted: true`). A **published** event, or one with RSVPs, is **cancelled** instead with the reason (default "Deleted by the host."), so guests' replies are kept (`deleted: false`). Completed and cancelled events can't be deleted. | 200, 400, 404, 409 |
| 5 | PUT | `/:id/invitation` | Customize the invitation template, message and RSVP deadline, and optionally its colours (`palette`) and `font` (#74) | 200, 400, 404, 409 |
| 5b | POST | `/:id/invitation/cover` | Upload a cover picture (multipart/form-data, field `cover`; JPG, PNG or WebP, up to 2 MB) with the shared upload helper. Returns `{ url }`; save it as `coverImage` with `PUT /:id/invitation`. | 201, 400, 404, 409, 413, 503 |
| 6 | PATCH | `/:id/status` | Publish, complete or cancel | 200, 400, 404, 409 |
| 7 | POST | `/:id/rsvps` | A guest replies yes, no or maybe. Replying again updates the reply. | 201 (new), 200 (updated), 400, 404, 409 |
| 8 | GET | `/:id/food-plan` | Recommended food quantities from current attendance | 200, 400, 404 |
| 9 | PATCH | `/:id/food-plan` | Apply the recommendation to the menu | 200, 400, 404, 409 |
| 10 | POST | `/:id/expenses` | Add an expense split equally, by amounts or by percentages | 201, 400, 404, 409 |
| 11 | GET | `/:id/expenses?category=` | List expenses with a budget summary | 200, 400, 404 |
| 12 | GET | `/:id/balances` | Who paid what, who owes whom, and the payments that settle everyone | 200, 400, 404 |
| 13 | POST | `/:id/contributions` | Pledge cash, a sponsorship or an in-kind gift | 201, 400, 404, 409 |
| 14 | GET | `/:id/contributions?status=&kind=` | List contributions. Pledged and received money are reported separately. | 200, 400, 404 |
| 15 | PATCH | `/:id/contributions/:contributionId` | Mark a pledge received, or cancel it | 200, 400, 404, 409 |
| 16 | POST | `/:id/contributions/:contributionId/checkout` | Pay a cash or sponsorship pledge online through the shared SSLCOMMERZ sandbox checkout (#78, #97). Returns the payment page URL. | 201, 400, 404, 409, 502, 503 |
| 17 | GET | `/:id/report` | The event report (#100): money and food outcomes, at the level of the host's plan | 200, 400, 404 |
| 17b | GET | `/:id/report/download` | The same report as a CSV file (Plus and above) | 200, 403, 404 |
| 17c | GET | `/reports/consolidated?format=json\|csv` | One report across all the host's events (Enterprise) | 200, 400, 403 |

Also: **`GET /api/dietary-tags`** (no login needed) returns the shared diet list for pages, e.g. `{ "tag": "gluten_free", "label": "Gluten-free", "allergy": true }`. It comes from `utils/dietaryTags.js`, so pages never keep their own copy (#11).

### Feature 1: Event planning

**1. Create an event**: `POST /api/events`
```json
{
  "title": "BRAC CSE Farewell Dinner",
  "eventType": "community",
  "eventDate": "2026-12-04T19:00:00+06:00",
  "division": "Dhaka",
  "venue": "Nimontron Banquet Hall, Merul Badda, Dhaka",
  "guestCount": 120,
  "budget": 250000,
  "organizers": ["Tareq Sujat", "Tasmin Akter Ridita", "Mehreen Mallick Fiona"],
  "menu": [
    { "name": "Beef tehari", "category": "main", "portionPerGuest": 0.3, "unit": "kg", "dietaryTags": ["halal"] },
    { "name": "Mango lassi", "category": "drink", "portionPerGuest": 0.25, "unit": "litre", "dietaryTags": ["vegetarian"] }
  ],
  "dietaryRequirements": ["Halal meat only"],
  "dietaryTags": ["halal", "Gluten-free"],
  "customDietaryTags": ["no shellfish"]
}
```
`201`: `{ "success": true, "message": "Event created as a draft.", "data": { "status": "draft", "menu": [{ "name": "Beef tehari", "plannedQuantity": 36, ... }], "rsvpSummary": { ... } } }`

- `eventType`: wedding, birthday, corporate, religious, community, other.
- `division`: one of the eight divisions (Dhaka, Chattogram, Rajshahi, Khulna, Barishal, Sylhet, Rangpur, Mymensingh). Matching ignores case.
- Menu `unit`: kg, g, litre, ml, piece, plate, bowl, packet, box, tray, meal_box (the shared list in `utils/units.js`, #34). `dietaryTags`: vegetarian, vegan, halal, gluten_free, nut_free, dairy_free, diabetic.
- `portionPerGuest`: more than 0 and at most 10 kg, 10 litres or 10 items per guest (10,000 for g and ml).
- `plannedQuantity` = `portionPerGuest × guestCount`, rounded **up**. kg, g, litre and ml are rounded to 0.1 and other units to whole numbers.
- `eventDate` must be in the future. Unknown fields are rejected, and `status` gives a hint to use API 6.
- **Diets (#11):** `dietaryTags` (on the event, on each dish, and `dietaryNeeds` on RSVPs) only take the shared list. Case, spaces and hyphens don't matter (`"Gluten-free"` → `gluten_free`), repeats are dropped, and anything else gets a 400 that names it.
- `customDietaryTags`: up to 10 of the host's own needs, 2 to 40 characters each, stored in lower case (`"No Shellfish"` → `"no shellfish"`). They stay separate from the shared list, and a shared diet typed here (`"Vegan"`) gets a 400 so it's chosen as a tag instead. `dietaryRequirements` remains free-text notes for the caterer.
- `theme` (optional): how the event's pages look, one of `wedding`, `holud`, `mehendi`, `walima`, `aqiqah`, `iftar`, `eid`, `boishakh`, `birthday`, `office`, `festival`. `null` (the default) means the one that suits `eventType`; send `null` or `""` in a PATCH to go back to it. Anything else is a 400.

**2. List events**: `GET /api/events?status=published`
`200`: `{ "success": true, "count": 2, "data": [ { ..., "rsvpSummary": { ... } } ] }`. The list leaves out full RSVP lists and history. `q` searches titles as plain text, not as a regex.

**3. One event**: `GET /api/events/a03a00000000000000000001`
`200`: the full event, plus:
```json
"rsvpSummary": { "expectedGuests": 150, "replies": 6, "attending": 14, "maybe": 2, "declined": 2, "awaitingReply": 132, "rsvpStatus": "open" },
"dietarySummary": {
  "tags": [
    { "tag": "vegetarian", "label": "Vegetarian", "allergy": false, "requiredByHost": false, "attending": 3, "maybe": 0,
      "servedBy": ["Mixed vegetable curry", "Borhani", "Firni"], "covered": true },
    { "tag": "gluten_free", "label": "Gluten-free", "allergy": true, "requiredByHost": false, "attending": 2, "maybe": 0,
      "servedBy": ["Chicken roast", "Mixed vegetable curry", "Firni"], "covered": true },
    { "tag": "diabetic", "label": "Diabetic", "allergy": false, "requiredByHost": false, "attending": 0, "maybe": 2,
      "servedBy": [], "covered": false }
  ],
  "custom": [],
  "uncovered": ["diabetic"]
}
```
`dietarySummary` (#11) lists every diet the host chose or a guest needs, in the shared list's order:
- **People, not replies:** each reply counts its `partySize`. "yes" (`attending`) and "maybe" are counted separately, and "no" replies don't count. A guest who replies again replaces their old reply, so nobody is counted twice.
- **`servedBy`** lists the dishes tagged with that diet. **`uncovered`** lists the diets someone needs that no dish suits.
- **`custom`** lists the host's and guests' own needs with the same counts. Dishes only carry shared tags, so custom needs can't be checked against the menu.

**4. Update an event**: `PATCH /api/events/a03a00000000000000000002`
```json
{ "guestCount": 45, "budget": 65000, "venue": "Rooftop Garden, GEC Circle, Chattogram (covered area)" }
```
`200`: `{ "message": "Event updated: venue, guestCount, budget.", "foodPlanNeedsUpdate": true, "data": { ... "history": [ ..., { "type": "updated", "changes": [{ "field": "guestCount", "from": 40, "to": 45 }, ...] }] } }`

Every change is stored in `history` with its old and new values. Sending the same values again returns `"Nothing changed."`.

**5. Customize the invitation**: `PUT /api/events/a03a00000000000000000002/invitation`
```json
{
  "template": "floral",
  "message": "Dear {guest}, Ayaan is turning 5! Join us for {title} on {date} at {venue}. Please reply by {deadline}.",
  "rsvpDeadline": "2026-11-20T23:59:00+06:00"
}
```
Optional (#74): `"palette"` (one of `gold`, `rose`, `emerald`, `royal`, `mehndi`, `sky`, `plum`, `midnight`, `slate`) and `"font"` (`serif`, `sans`, `elegant`, `rounded`). Left out, the template's own colours and font are used. Only these ids are accepted (400 otherwise); the app draws them from its own list, where every palette keeps text at a contrast of at least 4.5:1 (`utils/invitationDesign.js`). The public invitation (`GET /api/invitations/:token`) returns both.

`200`: `{ "message": "Invitation saved.", "data": { "invitation": { ... }, "preview": "Dear Guest, Ayaan is turning 5! Join us for Ayaan's 5th Birthday Party on Friday, 27 November 2026 at 17:00 at Rooftop Garden, ... Please reply by Friday, 20 November 2026 at 23:59." } }`

- Templates: classic, floral, modern, minimal.
- Placeholders: `{guest}`, `{title}`, `{date}`, `{venue}` and `{deadline}`. Any other placeholder gets a 400.
- Dates are shown in Dhaka time.

**6. Change status**: `PATCH /api/events/a03a00000000000000000002/status` with body `{ "status": "published" }`
`200`: `{ "message": "Event published.", "data": { "status": "published", ... } }`. To cancel, send `{ "status": "cancelled", "reason": "..." }`. A reason is required.

**7. RSVP**: `POST /api/events/a03a00000000000000000001/rsvps`
```json
{ "guestName": "Tahmina Rahman", "contact": "tahmina.rahman@example.com", "response": "yes", "partySize": 3, "dietaryNeeds": ["vegetarian"], "customDietaryNeeds": ["no onion"] }
```
`customDietaryNeeds` is optional: up to 5 of the guest's own needs, with the same rules as `customDietaryTags`.
`201`:
```json
{ "success": true, "message": "RSVP recorded.",
  "data": { "rsvp": { "guestName": "Tahmina Rahman", "response": "yes", "partySize": 3, ... },
            "attendance": { "expectedGuests": 150, "replies": 7, "attending": 17, "maybe": 2, "declined": 2, "awaitingReply": 129, "rsvpStatus": "open" },
            "foodPlanNeedsUpdate": true } }
```
- `contact` is an email address or phone number, and it identifies the guest. Sending again with the same contact updates the reply and returns `200` with `"RSVP updated."`, so no duplicate is created.
- `partySize` (1–10, default 1) is the number of people the reply covers.

**8. Food plan**: `GET /api/events/a03a00000000000000000001/food-plan`
```json
{ "success": true, "data": {
  "headcount": 148,
  "headcountRule": "attending + maybe + awaiting reply (RSVPs are not closed yet)",
  "lastPlannedFor": 150, "needsUpdate": true,
  "items": [ { "name": "Mutton kacchi biryani", "unit": "kg", "portionPerGuest": 0.4, "plannedQuantity": 60, "recommendedQuantity": 59.2, "change": -0.8 }, ... ],
  "dietaryNeeds": [ { "need": "vegetarian", "guests": 3, "servedBy": ["Mixed vegetable curry", "Borhani", "Firni"] },
                    { "need": "diabetic", "guests": 2, "servedBy": [] } ],
  "unmetDietaryNeeds": ["diabetic"] } }
```

**9. Apply the food plan**: `PATCH /api/events/a03a00000000000000000001/food-plan` with body `{ "note": "Adjusted after the first week of RSVPs" }`
`200`: `{ "message": "Food plan updated for 148 guests.", "changes": [{ "field": "headcount", "from": 150, "to": 148 }, { "field": "Chicken roast (piece)", "from": 150, "to": 148 }, ...], "data": { ...plan, "needsUpdate": false } }`

### Feature 2: Expenses and contributions

**10. Add an expense**: `POST /api/events/a03a00000000000000000001/expenses`
```json
{ "title": "Photography and videography", "category": "entertainment", "amount": 45000,
  "paidBy": "Mitu Rahman", "splitType": "equal", "notes": "Advance to Dhaka Wedding Diary" }
```
`201`:
```json
{ "success": true, "message": "Expense added.",
  "budget": { "currency": "BDT", "budget": 800000, "spent": 498000, "remaining": 302000, "usedPercent": 62.3, "overBudget": false, "byCategory": { ... } },
  "data": { "shares": [ { "member": "Arif Hossain", "amount": 15000 }, { "member": "Mitu Rahman", "amount": 15000 }, { "member": "Sabbir Ahmed", "amount": 15000 } ], ... } }
```
Split types:
- `equal`: split between all organizers, or only the names in `participants`.
- `custom`: `"shares": [{ "member": "...", "amount": 5000 }, ...]`. The amounts must add up to `amount`.
- `percentage`: `"shares": [{ "member": "...", "percent": 40 }, ...]`. The percentages must add up to 100.

Shares are worked out in paisa, so they always add up exactly to the amount. For example, BDT 10,000 split three ways is 3333.34 + 3333.33 + 3333.33. `paidBy` and every member must be one of the event's organizers. Names are matched without case. Going over budget is allowed, but the message warns about it.

**11. List expenses**: `GET /api/events/a03a00000000000000000001/expenses`
`200` (fresh seed): `{ "success": true, "count": 4, "budget": { "budget": 800000, "spent": 453000, "remaining": 347000, "overBudget": false, ... }, "data": [ ... ] }`

**12. Balances**: `GET /api/events/a03a00000000000000000001/balances` (seed values)
```json
{ "success": true, "data": {
  "totalSpent": 453000,
  "balances": [ { "member": "Arif Hossain", "paid": 350000, "share": 150666.67, "net": 199333.33, "status": "gets_back" },
                { "member": "Mitu Rahman", "paid": 85000, "share": 151166.67, "net": -66166.67, "status": "owes" },
                { "member": "Sabbir Ahmed", "paid": 18000, "share": 151166.66, "net": -133166.66, "status": "owes" } ],
  "settlements": [ { "from": "Sabbir Ahmed", "to": "Arif Hossain", "amount": 133166.66 },
                   { "from": "Mitu Rahman", "to": "Arif Hossain", "amount": 66166.67 } ],
  "contributionsReceived": 38000, "netCostAfterContributions": 415000 } }
```
- `net` is `paid − share`. All `net` values add up to 0.
- `settlements` is the list of payments that settles everyone (the biggest debtor pays the biggest creditor first).
- Only **received** money counts as `contributionsReceived`, never pledges.

**13. Pledge a contribution**: `POST /api/events/a03a00000000000000000001/contributions`
```json
{ "contributorName": "Nurul Amin", "contributorType": "family", "kind": "cash", "amount": 20000, "note": "Bride's maternal uncle" }
```
In-kind: `{ "contributorName": "Monir Hossain", "contributorType": "friend", "kind": "in_kind", "itemDescription": "Sound system and DJ for the holud night", "estimatedValue": 8000 }`
`201`: `{ "message": "Pledge recorded. It counts as received only after it is confirmed.", "data": { "status": "pledged", "pledgedAmount": 20000, "receivedAmount": null, ... } }`
- `kind`: cash, in_kind or sponsorship. A sponsorship must come from a `sponsor` or an `organization`.
- If the same contributor already has an open pledge of the same kind and amount (or the same item), you get a 409. A unique database index enforces this, so two requests sent at the same moment can't both be saved.

**14. List contributions**: `GET /api/events/a03a00000000000000000001/contributions`
```json
{ "success": true, "count": 5,
  "summary": { "currency": "BDT",
    "money": { "pledgedNotYetReceived": 50000, "received": 38000 },
    "inKind": { "pledgedItems": 1, "receivedItems": 0, "receivedEstimatedValue": 0 },
    "counts": { "pledged": 2, "received": 2, "cancelled": 1 } },
  "data": [ ... ] }
```

**15. Receive or cancel a pledge**: `PATCH /api/events/a03a00000000000000000001/contributions/a03a00000000000000000301`
```json
{ "status": "received", "receivedAmount": 45000, "paymentMethod": "bank_transfer", "note": "Remaining 5,000 promised later" }
```
`200`: `{ "message": "Contribution marked as received.", "data": { "pledgedAmount": 50000, "receivedAmount": 45000, "status": "received", ... }, "pledgeCheck": { "pledged": 50000, "received": 45000, "difference": -5000, "fullyReceived": false } }`
- The pledged amount is **never overwritten**. The received amount is stored next to it.
- `paymentMethod` can be cash, bank_transfer or mobile_banking. `sandbox_checkout` is refused here (400): a pledge paid online is marked received only by the shared checkout (#78), after the gateway confirmed the payment on the server.
- **Paid online (#97):** the checkout's "paid" step calls `confirmContributionPayment({ contributionId, tranId, amountBdt, paidAt })` from `utils/contributionPayments.js`, only after the backend validated the payment with SSLCOMMERZ (#79). It sets `status: "received"`, `paymentMethod: "sandbox_checkout"` and `paymentTranId`. Calling it again with the same `tranId` (a repeated gateway callback) changes nothing, so the money is counted once; one payment can't confirm two contributions (409 PAYMENT_ALREADY_USED), and a pledge that is already received or cancelled is never overwritten (409 CONTRIBUTION_NOT_OPEN).
- In-kind gifts are received with `{ "status": "received" }`. To cancel, send `{ "status": "cancelled", "reason": "..." }`.

**16. Pay a pledge online (#97)**: `POST /api/events/a03a00000000000000000001/contributions/a03a00000000000000000301/checkout` (no body)

`201`: `{ "message": "Payment page ready. ...", "data": { "url": "https://sandbox.sslcommerz.com/EasyCheckOut/...", "payment": { "tranId": "UTS-...", "purpose": "contribution", "amountBdt": 50000, "status": "initiated", "returnPath": "/events/a03a00000000000000000001", ... } } }`
- The browser goes to `url` and pays on the **sandbox** page (test cards or test bKash; no real money).
- The amount is always the **pledged amount** from the database. Any body is refused (400), so the browser can't choose what is charged.
- Only open (`pledged`) cash and sponsorship pledges: in-kind gives 400 NOT_A_MONEY_CONTRIBUTION, a received or cancelled pledge 409 CONTRIBUTION_NOT_OPEN, a cancelled event 409 EVENT_CANCELLED, an amount outside BDT 10 to 500,000 400 AMOUNT_OUT_OF_RANGE. Store keys missing: 503 PAYMENT_NOT_SET_UP; the gateway refusing: 502 CHECKOUT_UNAVAILABLE (see `PAYMENT_API_GUIDE.md`).
- The pledge becomes `received` only when SSLCOMMERZ's validation API confirms the payment (#79), with `paymentMethod: "sandbox_checkout"` and the payment's `tranId`. A failed or cancelled payment leaves it `pledged`.
- If the pledge was received or cancelled by hand while the contributor was paying, the payment stays `paid` with the reason in its `fulfillmentError`, and the pledge is not changed: refund or review that payment by hand. The same happens to a second checkout for the same pledge, so the money is never counted twice.

### Feature 3: Event reports (#100)

**17. The event report**: `GET /api/events/a03a00000000000000000001/report`

`200`: `{ "data": { "event": {...}, "access": { "plan": "Starter", "level": "standard", "canDownload": false, "canConsolidate": false }, "money": {...}, "food": {...} } }`

- **money**: `budget`, `spent`, `byCategory`; `contributions.confirmed { count, amount }` counts only **received** cash and sponsorships; `openPledges` is shown apart and is **never** counted as money in; `confirmedInKind { count, estimatedValue }`; `netCost` = spent − confirmed; `balances` and `settlements` (the same as `GET /:id/balances`) and `outstanding`, the total still to settle between organizers; `contributors`, one row per contributor recognised for what actually arrived.
- **Each confirmed contribution is counted once**, by its id. A pledge can be received only once (a second "received" is `409`), and editing it later doesn't add it again.
- **food**: the event's leftover food (listings with this `eventId` → reservations → pickups → deliveries). `orphanage { deliveries, received, accepted, disputed, awaitingConfirmation }` and `street { deliveries, distributed, disputed }` are **separate categories and are never added together**. A delivery's category comes from its coordinator's `coordinatorType`. Quantities are lists per unit, e.g. `[{ "unit": "kg", "quantity": 14.5 }]`, because kg and plates can't be added. Also `offered`, `inProgress`, `cancelledPickups`, and `unclassified` for old deliveries whose coordinator type isn't known. The received quantity is the delivery receipt's, or the pickup's until a receipt is recorded. Street distribution is aggregate only: no receiver names.
- **Plan levels** (#75 benefits, via `utils/planCheck.js`): Starter on screen; Plus `downloadableReports` (17b); Pro `detailedReports` adds `money.expenses`, `money.contributionLines` and `food.deliveries` (also in the file); Enterprise `consolidatedReports` (17c). Without the benefit: `403 PLAN_UPGRADE_REQUIRED`, naming the plan that has it.
- The CSV starts with a byte-order mark (so spreadsheet apps read Bangla names), and any text starting with `=`, `+`, `-` or `@` is prefixed with `'` so it can't run as a spreadsheet formula.
- **17c** sums money across the host's own events (at most 200, newest first) and food per unit, still keeping orphanage and street apart.
- When #99 adds partial acceptance and remaining quantities to deliveries, `utils/eventReport.js` is the one place to read them.

---

## 5. Business rules

**Event status:**
```
draft ──► published ──► completed
  └──────────┴────────► cancelled          (reason required)
```
- **Publishing:** needs an invitation (409 INVITATION_MISSING), a future event date and a future RSVP deadline.
- **Completing:** only possible after the event date (409 EVENT_NOT_HELD_YET).
- **Final states:** completed and cancelled events are locked. Edits, invitation changes and food-plan changes return 409 EVENT_LOCKED.
- **No double changes:** a status change only saves if the event is still in the status that was read, so two simultaneous requests can't both succeed.

**RSVPs and attendance:**
- RSVPs are accepted only for published events and before the deadline.
- `attending + maybe` can never exceed `guestCount` (409 GUEST_LIMIT_REACHED), and `guestCount` can't be lowered below it (409 GUEST_COUNT_TOO_LOW).
- Each reply is saved only if the event hasn't changed since it was read (version check), so simultaneous replies can't create duplicates or overfill the event.

**Food plan:**
- While RSVPs are open, the headcount is `attending + maybe + awaiting reply`. Until a guest declines, they are still planned for.
- After the deadline, the headcount is `attending + maybe`.
- Quantities are rounded up.
- `unmetDietaryNeeds` lists the needs that guests reported but no menu item covers.
- Applying the plan stores the old and new quantities in `history`.
- When a guest's reply makes an up-to-date plan out of date, the host gets one notification (the bell in the navbar, `utils/notify.js`). Later replies don't repeat it until the host applies a new plan (rejecting a suggestion keeps the plan out of date, so it sends no new alert). A failed notification never fails the guest's RSVP.

**Active events and the plan (#70):**
- An event is **active** while it is `draft` or `published` **and** its date hasn't passed. Completed and cancelled events, and events whose date has passed, don't count.
- Each plan allows a number of active events: Starter 1, Plus 3, Pro 5, Enterprise 10. Creating one more answers `403 PLAN_LIMIT_REACHED` with the limit, the plan and an upgrade hint. Moving a past event's date into the future also counts as adding one.
- The limit comes from `utils/planCheck.js`, which uses the shared plan check (#76, `utils/planLimits.js`) once it is merged. Until then there are no capped plans: active events are unlimited (`limit: null`) so existing hosts aren't locked out. AI requests and other limits keep Starter's values.
- Existing events are never hidden or locked by the limit: they stay readable and editable, also after a plan ends.
- Two events created at the same moment can't go over the limit: the count is checked again after saving, and an event over the limit is removed and refused.

**Expenses and contributions:**
- Expenses can't be added to cancelled events.
- An organizer who already has expenses can't be removed from the event (409 ORGANIZER_HAS_EXPENSES).
- Pledges move `pledged → received` or `pledged → cancelled` and never change after that.
- Pledged and received money are always reported separately.

---

## 6. Error codes

| Status | Code | When |
|---|---|---|
| 400 | `VALIDATION_ERROR` | Missing or invalid field, unknown field, invalid query filter, past date, bad placeholder |
| 400 | `INVALID_ID` | The id in the URL is not a valid MongoDB id (shared middleware) |
| 400 | `MALFORMED_JSON` | The body is not valid JSON (shared middleware) |
| 400 | `UNKNOWN_MEMBER` | `paidBy`, `participants` or a share `member` is not an organizer |
| 400 | `SPLIT_MISMATCH` | Custom shares don't add up to the amount, or percentages don't add up to 100 |
| 401 | `AUTH_REQUIRED` | Not logged in |
| 403 | `FORBIDDEN` | The account isn't a `host` |
| 403 | `PLAN_LIMIT_REACHED` | The plan's active event limit is reached (#70) |
| 403 | `PLAN_UPGRADE_REQUIRED` | The plan doesn't include this report level (#100): downloads need Plus, the consolidated report Enterprise |
| 404 | `EVENT_NOT_FOUND` | No event with that id, or it belongs to another host |
| 404 | `CONTRIBUTION_NOT_FOUND` | No contribution with that id for that event |
| 404 | `ROUTE_NOT_FOUND` | Unknown `/api` URL (shared middleware) |
| 409 | `EVENT_LOCKED` | The event is completed or cancelled |
| 409 | `INVALID_TRANSITION` | Status change not allowed (event or contribution) |
| 409 | `STATUS_CHANGED` / `EVENT_CHANGED` / `RSVP_CONFLICT` | Another request changed the record first. Try again. |
| 409 | `INVITATION_MISSING`, `EVENT_DATE_PASSED`, `RSVP_DEADLINE_PASSED` | The event can't be published yet |
| 409 | `EVENT_NOT_HELD_YET` | The event can't be completed before its date |
| 409 | `EVENT_NOT_OPEN`, `RSVP_CLOSED`, `GUEST_LIMIT_REACHED` | RSVP not accepted |
| 409 | `GUEST_COUNT_TOO_LOW`, `DEADLINE_AFTER_EVENT`, `ORGANIZER_HAS_EXPENSES` | The edit conflicts with existing RSVPs, the invitation or expenses |
| 409 | `MENU_EMPTY`, `FOOD_PLAN_UP_TO_DATE` | Nothing to plan, or the plan already matches |
| 409 | `EVENT_CANCELLED` | No expenses or pledges on a cancelled event |
| 409 | `DUPLICATE_PLEDGE` | The same pledge is already open |
| 400 | `NOT_A_MONEY_CONTRIBUTION` | Paying an in-kind pledge online |
| 409 | `CONTRIBUTION_NOT_OPEN` | Paying a pledge online that is already received or cancelled |
| 400 / 502 / 503 | `AMOUNT_OUT_OF_RANGE` / `CHECKOUT_UNAVAILABLE` / `PAYMENT_NOT_SET_UP` | From the shared checkout (`PAYMENT_API_GUIDE.md`) |

---

## 7. Testing

### Automated tests
```powershell
npm test
```
`tests/event.test.js` starts its own in-memory MongoDB, so it never touches the real database. Before each test it clears only the `events`, `eventexpenses` and `eventcontributions` collections and then runs the seed. It covers the following, alongside the existing tests:
- the success path, 400s, 404s and 409s for all 15 endpoints
- every status transition
- requests sent at the same moment: status change, RSVP, duplicate pledge and double receipt
- exact paisa splitting
- seed idempotency and reset
- login and ownership (#9) with two host accounts: 401 when logged out, 403 for other roles, 404 for another host on every `/:id` endpoint, only your own events listed, the upcoming and past lists, delete versus cancel

`tests/contributionPayments.test.js` and `tests/contributionCheckout.test.js` cover paying a pledge online (#97) with the gateway mocked: the amount comes from the pledge, owner only, in-kind/closed pledges refused, received once when SSLCOMMERZ confirms it (repeated callbacks included), left open when it doesn't, and a second payment for the same pledge never counted.

### Postman
1. Run `npm run seed:event:reset`, then `npm start`.
2. Import `postman/EVENT.postman_collection.json` and `postman/EVENT_Local.postman_environment.json`, and select the **UTSHOB Event Local - 22201813** environment.
3. Run the requests in order. Request 0 logs in as the demo host, and Postman keeps the cookie for the rest of the run: 40 requests with 120 test assertions, covering the main request for each API plus its error cases.
4. Run `seed:event:reset` again before repeating the run. Publishing, applying the food plan and receiving a pledge only succeed once per reset.
