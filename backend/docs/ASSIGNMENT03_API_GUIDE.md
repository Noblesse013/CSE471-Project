# UTSHOB – CSE471 Assignment 03 API Guide

**Student:** Mehreen Mallick Fiona · **ID:** 22301024 · **Group:** 08 · **Section:** 03
**Features:** (1) Pickup Coordination · (2) Incoming Deliveries
**Local URL:** `http://localhost:1024`

> **Security notice:** There is no login yet, so these endpoints are for local coursework only. Anyone who can reach the server can call them. A public version would need user login, role checks, rate limiting and HTTPS.

---

## 1. Setup and run

Run these in **PowerShell** from the `backend` folder:

```powershell
cd K:\NorthAxis\Utsob\CSE471-Project\backend
npm install
# Only if you do not have a .env yet:
Copy-Item .env.example .env   # then fill in MONGODB_URI
npm test                      # automated tests (in-memory database, never Atlas)
npm run seed:assignment       # adds sample collectors, pickups and deliveries
npm start                     # http://localhost:1024
```

| Command | What it does |
|---|---|
| `npm start` | Starts the server. Uses `PORT` from `.env`, or 1024 if `PORT` is empty. |
| `npm test` | Runs 17 automated tests against a temporary in-memory MongoDB. Never touches Atlas. |
| `npm run seed:assignment` | Inserts the sample records **only if they are missing**. |
| `npm run seed:assignment:reset` | Puts **only** the sample records back to their starting state, so you can test again. |

**Seeding rules:**
- The seed never drops collections, never runs on server start, and never touches records it did not create.
- Every seeded record has a fixed `_id` and a `seedKey` starting with `a03-`.

### `.env` variables

| Variable | Required | Meaning |
|---|---|---|
| `MONGODB_URI` | yes | Your MongoDB Atlas connection string. Never commit it. |
| `PORT` | no | Falls back to 1024. |
| `TELEGRAM_BOT_TOKEN` | no | A bot token from @BotFather. Only used by the status check. |

---

## 2. File structure: routes → controllers → models

```text
backend/
├── app.js                                  express.json(), mounts routes, JSON errors for /api
├── routes/api/
│   ├── index.js                            combines the two feature routers
│   ├── pickupCoordinationRoutes.js         Feature 1 URLs
│   └── deliveryRoutes.js                   Feature 2 URLs
├── controllers/
│   ├── pickupController.js                 list, details, assignment, status + delay
│   ├── collectorController.js              collector list
│   ├── notificationController.js           message previews (never sends)
│   ├── telegramController.js               Telegram configuration status
│   └── deliveryController.js               list, details, receipt, disputes
├── models/                                 Collector.js, Pickup.js, Delivery.js
├── middleware/apiErrors.js                 turns thrown errors into JSON
├── utils/apiResponse.js                    ApiError and asyncHandler
├── scripts/seedAssignment03.js             sample data
├── tests/assignment03.test.js              automated tests
├── postman/                                collection and environment
└── docs/                                   this guide and the submission sheet
```

**Request flow:** Postman → route (URL and method) → controller (checks and rules) → model (MongoDB) → JSON response.

---

## 3. Response format

```json
{ "success": true, "data": { ... } }
```
List endpoints also include `"count"`.

```json
{ "success": false, "error": { "code": "INVALID_TRANSITION", "message": "Cannot change status from 'assigned' to 'delivered'. Allowed: collected, cancelled" } }
```

| Status | When |
|---|---|
| 200 | Successful read or update. |
| 201 | Receipt or dispute created. |
| 400 | Bad input: invalid id, missing field, wrong value or malformed JSON. |
| 404 | Record or route not found. |
| 409 | Not allowed in the current state, for example an invalid status change, an ineligible collector, a pickup that is no longer pending, a duplicate receipt, an open dispute, or a delivery that hasn't happened yet. |
| 500 | Unexpected server error. |

---

## 4. Endpoint table

POST and PATCH requests need the header `Content-Type: application/json`.

| # | Method | URL | Body / parameters | Statuses |
|---|---|---|---|---|
| 1 | GET | `/api/pickups` | Query: `status`, `destination` (optional) | 200, 400 |
| 2 | GET | `/api/pickups/:id` | – | 200, 400, 404 |
| 3 | GET | `/api/collectors` | Query: `availability`, `eligible=true` (optional) | 200, 400 |
| 4 | PATCH | `/api/pickups/:id/assignment` | `{ "collectorId": "<id>", "note": "optional" }` | 200, 400, 404, 409 |
| 5 | PATCH | `/api/pickups/:id/status` | `{ "status": "collected" }`, `{ "status": "cancelled", "reason": "..." }` or `{ "event": "delay", "reason": "...", "revisedArrivalTime": "ISO date" }` | 200, 400, 404, 409 |
| 6 | GET | `/api/notifications/preview` | Query: `pickupId`, `type` = assignment / reminder / delay / cancellation | 200, 400, 404, 409 |
| 7 | GET | `/api/integrations/telegram/status` | Query: `verify=true` (optional) | 200 |
| 8 | GET | `/api/deliveries` | Query: `deliveryStatus`, `acceptanceStatus` (optional) | 200, 400 |
| 9 | GET | `/api/deliveries/:id` | – | 200, 400, 404 |
| 10 | POST | `/api/deliveries/:id/receipt` | `{ "receivedQuantity": 50, "receiverName": "Abdul Karim", "notes": "optional" }` | 201, 400, 404, 409 |
| 11 | POST | `/api/deliveries/:id/disputes` | `{ "reason": "quality_issue", "description": "at least 10 characters" }` | 201, 400, 404, 409 |

---

## 5. Business rules

**Pickup status order:**

```
pending ──(assignment)──► assigned ──► collected ──► in_transit ──► delivered
   └────────────────► cancelled ◄──────┴─────────────┴─────────────┘   (reason required)
```

- **Status changes:**
  - Skipping a step or leaving delivered/cancelled returns **409 INVALID_TRANSITION**.
  - `assigned` is reached only through the assignment endpoint.
- **Delay:** an activity entry, not a status. The pickup keeps its current status, and `revisedArrivalTime` must be in the future.
- **Assignment:**
  - The pickup must still be `pending`, otherwise **409 NOT_PENDING**.
  - The collector must be active and available, otherwise **409 COLLECTOR_NOT_ELIGIBLE**.
  - A successful assignment also creates the pickup's delivery record (one per pickup).
- **No double updates:** assignment and status changes only save if the pickup is still in the state it was read in. If two requests arrive together, only one wins and the other gets 409.
- **Deliveries:**
  - A delivery's `deliveryStatus` is worked out from its pickup's status:
    - pending → awaiting_assignment
    - assigned → scheduled
    - collected → picked_up
    - in_transit → in_transit
    - delivered → delivered
    - cancelled → cancelled
  - **Receipt:** only after delivery (409 NOT_DELIVERED_YET), and only once (409 RECEIPT_ALREADY_CONFIRMED).
  - **Dispute:** only after delivery, and one open dispute at a time (409 DISPUTE_ALREADY_OPEN). A disputed delivery stays disputed even if a receipt is confirmed later.
- **Previews and Telegram:**
  - Previews build message text from a real pickup and always return `"sent": false`.
  - Telegram status shows `configured` when a token is set. It shows `connected: true` only after `?verify=true` and Telegram confirms the token.
  - Nothing is ever sent.

---

## 6. Sample data (fixed ids)

| Postman variable | Id | Record |
|---|---|---|
| collectorId | `a03c00000000000000000002` | Nusrat Jahan – available |
| inactiveCollectorId | `a03c00000000000000000005` | Kamal Hossain – inactive |
| pendingPickupId | `a03f00000000000000000001` | P01 pending (main test pickup) |
| secondPendingPickupId | `a03f00000000000000000002` | P02 pending |
| assignedPickupId | `a03f00000000000000000003` | P03 assigned |
| cancelledPickupId | `a03f00000000000000000008` | P08 cancelled |
| delayedPickupId | `a03f00000000000000000010` | P10 assigned with a delay |
| inTransitDeliveryId | `a03d00000000000000000005` | delivery still in transit |
| deliveredDeliveryId | `a03d00000000000000000006` | delivered, no receipt yet |
| receivedDeliveryId | `a03d00000000000000000007` | delivered and received |
| disputedDeliveryId | `a03d00000000000000000009` | delivered with an open dispute |

---

## 7. Postman

1. Run `npm run seed:assignment:reset`, then `npm start`.
2. In Postman, click **Import** and select both files in `backend/postman/`.
3. Choose the **UTSHOB A03 Local** environment (top right).
4. Run **Feature 1** and then **Feature 2** in order: 26 requests, each with automatic checks.
   - Request 4.2 saves `newDeliveryId` for request 9.1.
   - Request 5.3 sets the future `revisedArrivalTime` automatically.
5. Assign, receipt and dispute only succeed once. Reset the seed before running again.

---

## 8. Screenshots

Screenshots must come from actually running the APIs. Never edit or fake a response. Each one should show:
- the method and full URL
- the Body tab (PATCH/POST) or the Params tab (GET)
- the status code
- the response in **Pretty** view

---

## 9. Known limitations

- No login or roles (see the security notice).
- No endpoints to create pickups or collectors. Data comes from the seed.
- Receipts and disputes are checked, then saved. Two identical requests at exactly the same moment could both pass the check.
- Dispute resolution, live Telegram sending and scheduled reminders are out of scope.
- Preview times use Asia/Dhaka. Stored times are UTC.
