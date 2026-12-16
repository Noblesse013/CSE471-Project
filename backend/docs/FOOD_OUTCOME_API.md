# Food outcomes API (#99)

What happened to food **after** a collector marked the pickup delivered (Module 2, #84).
It is built on the Assignment 03 `Delivery` record (one per pickup), so nothing is stored twice.

| Method | Path | Who | What it does |
|---|---|---|---|
| GET | `/api/pickups/:id/outcome` | The approved coordinator who received the food, the donor (or host) who posted it, admins | The outcome of one delivered pickup |
| POST | `/api/pickups/:id/outcome/confirm` | The approved **orphanage** coordinator who received the food | Confirm what arrived, once |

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
    "received": null,
    "parts": { "shortage": 0, "accepted": 0, "distributed": 0, "rejectedUnsafe": 0, "disputed": 0, "disposed": 0, "redirected": 0 },
    "remaining": 20,
    "coordinator": { "_id": "...", "name": "Hope Orphanage" },
    "donor": { "_id": "...", "name": "Dhaka Food Donor" },
    "confirmation": null,
    "log": [{ "type": "delivered", "quantity": 20, "parts": null, "note": null, "at": "2026-12-12T11:35:00.000Z", "actor": { "name": "Sabbir Ahmed", "role": "collector" } }],
    "actions": { "confirm": true }
  }
}
```
- `status`: `awaiting` (nothing recorded since delivery), `in_progress` (some recorded, or confirmed with food still to decide), `complete` (`remaining` is 0).
- `category`: `orphanage`, or `street` for outreach coordinators. The two are kept apart everywhere. Old records with no coordinator type are `unclassified`.
- `received` and `confirmation` stay `null` until the orphanage confirms. Each log entry's `parts` holds only the amounts that event added.
- `actions.confirm`: whether **this user** may confirm what arrived now, so the screen only offers what the server allows.
- Only names are shared, never emails or phone numbers.
- Errors: `400` invalid id · `401` not logged in · `404` missing **or not yours** (the same answer, so other people's pickups aren't revealed; collectors always get it) · `409 NOT_DELIVERED_YET`.

## Confirming what arrived (orphanage)
`POST /api/pickups/a03b00000000000000000001/outcome/confirm`
```json
{
  "received": 20,
  "accepted": 15,
  "rejectedUnsafe": 0,
  "disputed": 3,
  "disputeReason": "quality_issue",
  "disputeDetails": "One tray was cold",
  "note": "Served at lunch"
}
```
- `received` (how much arrived) is required, at most the delivered amount. What didn't arrive becomes the **shortage**.
- `accepted`, `rejectedUnsafe` and `disputed` are 0 when left out, and together at most `received`. **Partial acceptance** is fine: whatever arrived but isn't accepted, rejected or disputed stays as `remaining`.
- Counted units (plate, box…) take whole numbers; kg, g, litre and ml can have decimals.
- `rejectedUnsafe` needs `safetyReason` (up to 300 characters). Food rejected as unsafe is only recorded: it never goes back on the food post or to anyone else.
- `disputed` needs `disputeReason` (one of Assignment 03's `quantity_mismatch`, `quality_issue`, `spoiled`, `wrong_item`, `damaged_packaging`, `late_delivery`, `other`) and `disputeDetails` (up to 1000 characters). It also opens an Assignment 03 dispute (`status: "open"`) for admins to review.
- `note` is optional (up to 500 characters). A reason sent without its amount is ignored.
- It can be confirmed **once** (a conditional update, so two requests at the same moment can't both save). The log gets `{ type: "confirmed", actor, quantity: received, parts }`.
- The donor (or host) is told in the app, and on Telegram when they linked it and turned reminders on: *Hope Orphanage confirmed your "Chicken biryani": accepted 15 of 20 kg, 3 kg disputed, 2 kg not decided yet.* A failed message never undoes the confirmation.

`200`: `{ "success": true, "message": "What arrived is confirmed. We've let the donor know.", "data": <the outcome, as above> }`, where `data.confirmation` is `{ received, safetyReason, disputeReason, disputeDetails, note, by: { _id, name }, at }`.

Errors: `400 VALIDATION_ERROR` with the reason (e.g. *Accepted, rejected and disputed add up to 21 kg, which is more than the 20 kg that arrived.*) · `401` · `403 NOT_ALLOWED` for others who can see the outcome (the donor, admins, and the street outreach group, which records distribution instead) · `404` like reading · `409 NOT_DELIVERED_YET` · `409 ALREADY_CONFIRMED` (also when an admin already recorded an Assignment 03 receipt).

## For the event reports (#100)
`utils/foodOutcome.js` → `outcomeOf(delivery)` gives `{ category, unit, delivered, received, parts, remaining, status }` for one delivery record (a document or a lean object). This is the one place to read outcome numbers.

Confirming also fills the Assignment 03 fields the report reads today: `receipt.receivedQuantity` is what arrived, and `acceptanceStatus` is `disputed` when part is disputed, otherwise `accepted`. Those two can't show a partial acceptance (accepted 15 of 20 kg reads as 20 kg accepted), so the report should switch to `outcomeOf()`.
