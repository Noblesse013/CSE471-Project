# Food outcomes API (#99)

What happened to food **after** a collector marked the pickup delivered (Module 2, #84).
It is built on the Assignment 03 `Delivery` record (one per pickup), so nothing is stored twice.

| Method | Path | Who | What it does |
|---|---|---|---|
| GET | `/api/pickups/:id/outcome` | The approved coordinator who received the food, the donor (or host) who posted it, admins | The outcome of one delivered pickup |

## The one rule
In the delivery's unit:
```
delivered = shortage + accepted + distributed + rejectedUnsafe + disputed + disposed
          + redirected + remaining
```
- No part is below 0. `remaining` is never stored: it is worked out from the parts (`utils/foodOutcome.js` → `remainingOf`), so the two can't disagree.
- Amounts are rounded to 6 decimal places, so 0.1 kg + 0.2 kg counts as exactly 0.3 kg.
- `balanceProblem(delivered, parts)` says why a set of amounts breaks the rule, or gives `null` when they keep it. Anything that records amounts must check with it before saving.

## When the record starts
When a pickup becomes `delivered` (`PATCH /api/pickups/:id/status`), `recordDeliveredOutcome()` copies who and what onto the pickup's delivery record: the coordinator and their `coordinatorType`, the donor, the food post, the food name, the amount, the unit and the time. It logs `{ type: "delivered", actor, quantity, at }`, where `actor` is whoever pressed **Mark delivered**.
- Only the first call fills it (a conditional update), so a retry or two requests at the same moment change nothing.
- It is best-effort: if it fails, the delivery still succeeds, and the record is filled the first time someone reads the outcome. Pickups delivered before #99 are filled the same way.

## Reading an outcome
`GET /api/pickups/a03b00000000000000000001/outcome`

`200`:
```json
{
  "success": true,
  "data": {
    "_id": "...",
    "pickup": "a03b00000000000000000001",
    "recorded": true,
    "status": "awaiting",
    "category": "orphanage",
    "foodName": "Chicken biryani",
    "unit": "kg",
    "delivered": 20,
    "deliveredAt": "2026-12-12T11:35:00.000Z",
    "parts": { "shortage": 0, "accepted": 0, "distributed": 0, "rejectedUnsafe": 0, "disputed": 0, "disposed": 0, "redirected": 0 },
    "remaining": 20,
    "coordinator": { "_id": "...", "name": "Hope Orphanage" },
    "donor": { "_id": "...", "name": "Dhaka Food Donor" },
    "log": [{ "type": "delivered", "quantity": 20, "note": null, "at": "2026-12-12T11:35:00.000Z", "actor": { "name": "Sabbir Ahmed", "role": "collector" } }]
  }
}
```
- `status`: `awaiting` (nothing recorded since delivery), `in_progress` (some recorded), `complete` (`remaining` is 0).
- `category`: `orphanage`, or `street` for outreach coordinators. The two are kept apart everywhere. Old records with no coordinator type are `unclassified`.
- Only names are shared, never emails or phone numbers.
- Errors: `400` invalid id · `401` not logged in · `404` missing **or not yours** (the same answer, so other people's pickups aren't revealed; collectors always get it) · `409 NOT_DELIVERED_YET`.

## For the event reports (#100)
`utils/foodOutcome.js` → `outcomeOf(delivery)` gives `{ category, unit, delivered, parts, remaining, status }` for one delivery record (a document or a lean object). This is the one place to read outcome numbers. `acceptanceStatus` and `receipt.receivedQuantity` are unchanged.
