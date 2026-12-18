# Food outcomes API (#99)

What happened to food **after** a collector marked the pickup delivered (Module 2, #84).
It is built on the Assignment 03 `Delivery` record (one per pickup), so nothing is stored twice.

| Method | Path | Who | What it does |
|---|---|---|---|
| GET | `/api/pickups/:id/outcome` | The approved coordinator who received the food, the donor (or host) who posted it, admins | The outcome of one delivered pickup |
| POST | `/api/pickups/:id/outcome/confirm` | The approved **orphanage** coordinator who received the food | Confirm what arrived, once |
| POST | `/api/pickups/:id/outcome/distributions` | The approved **outreach** coordinator who received the food | Record what was handed out in the street (totals only), each time |

## The one rule
In the delivery's unit:
```
delivered = shortage + accepted + distributed + rejectedUnsafe + disputed + disposed
          + redirected + remaining
```
- No part is below 0. `remaining` is never stored: it is worked out from the parts (`utils/foodOutcome.js` → `remainingOf`), so the two can't disagree.
- Amounts are rounded to 6 decimal places, so 0.1 kg + 0.2 kg counts as exactly 0.3 kg.
- `balanceProblem(delivered, parts)` says why a set of amounts breaks the rule, or gives `null` when they keep it. Anything that records amounts must check with it before saving.
- Amounts added after the first record (street distribution so far) go through `addToParts(delivery, { distributed: 8 }, update)`. It saves only if the parts are still the ones it checked. If another entry was saved a moment earlier, it reads the new amounts and checks again, so two entries at the same moment can never both use the same food.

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
    "peopleServed": null,
    "parts": { "shortage": 0, "accepted": 0, "distributed": 0, "rejectedUnsafe": 0, "disputed": 0, "disposed": 0, "redirected": 0 },
    "remaining": 20,
    "coordinator": { "_id": "...", "name": "Hope Orphanage" },
    "donor": { "_id": "...", "name": "Dhaka Food Donor" },
    "confirmation": null,
    "distributions": [],
    "log": [{ "type": "delivered", "quantity": 20, "parts": null, "note": null, "at": "2026-12-12T11:35:00.000Z", "actor": { "name": "Sabbir Ahmed", "role": "collector" } }],
    "actions": { "confirm": true, "distribute": false }
  }
}
```
- `status`: `awaiting` (nothing recorded since delivery), `in_progress` (some recorded, or confirmed with food still to decide), `complete` (`remaining` is 0).
- `category`: `orphanage`, or `street` for outreach coordinators. The two are kept apart everywhere. Old records with no coordinator type are `unclassified`.
- `received` and `confirmation` stay `null` until the orphanage confirms. Each log entry's `parts` holds only the amounts that event added.
- `distributions` lists what a street outreach group handed out, oldest day first, and `peopleServed` adds up about how many people it reached. `peopleServed` is `null` when the food didn't go to an outreach group.
- `actions.confirm` and `actions.distribute`: whether **this user** may confirm what arrived, or record a street distribution, now. The screen only offers what the server allows.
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
- Until it is confirmed, nobody can ask for a correction or a destination change for orphanage food (`409 CONFIRM_FIRST`), and an admin can't approve one that was sent earlier (it stays pending; rejecting is still allowed). Otherwise an approved change plus a later confirmation would count the same food twice.
- It can be confirmed **once** (a conditional update, so two requests at the same moment can't both save). The log gets `{ type: "confirmed", actor, quantity: received, parts }`.
- The donor (or host) is told in the app, and on Telegram when they linked it and turned reminders on: *Hope Orphanage confirmed your "Chicken biryani": accepted 15 of 20 kg, 3 kg disputed, 2 kg not decided yet.* A failed message never undoes the confirmation.

`200`: `{ "success": true, "message": "What arrived is confirmed. We've let the donor know.", "data": <the outcome, as above> }`, where `data.confirmation` is `{ received, safetyReason, disputeReason, disputeDetails, note, by: { _id, name }, at }`.

Errors: `400 VALIDATION_ERROR` with the reason (e.g. *Accepted, rejected and disputed add up to 21 kg, which is more than the 20 kg that arrived.*) · `401` · `403 NOT_ALLOWED` for others who can see the outcome (the donor, admins, and the street outreach group, which records distribution instead) · `404` like reading · `409 NOT_DELIVERED_YET` · `409 ALREADY_CONFIRMED` (also when an admin already recorded an Assignment 03 receipt) · `409 OUTCOME_CHANGED` (something, such as an approved correction, was already recorded for this food, so what arrived can't be confirmed as a whole; an admin corrects it instead).

## Recording street distribution (outreach)
`POST /api/pickups/a03b00000000000000000002/outcome/distributions`, once for each time food is handed out:
```json
{
  "quantity": 8,
  "peopleServed": 40,
  "area": "Kamalapur station",
  "distributedOn": "2026-12-12"
}
```
- **Totals only.** These four fields are the only ones taken. Any other field (a name, a phone number, an account, a photo…) is refused with `400`, not quietly dropped, and there is no upload. An area with a phone number or an email address in it is refused too.
- `quantity` (required) is more than 0, in the delivery's unit: counted units (plate, box…) take whole numbers. Together with what is already recorded it can't be more than was delivered.
- `peopleServed` (required) is about how many people were given food: a whole number from 1 to 10,000.
- `area` (required, up to 100 characters) is where it was handed out.
- `distributedOn` is the Dhaka day, `YYYY-MM-DD`: today when left out, never in the future, and never before the day the food was delivered.
- Each entry adds its amount to `parts.distributed` through `addToParts()`, so two entries at the same moment can't both use the same food. The log gets `{ type: "distributed", actor, quantity, parts: { distributed } }`.
- The donor (or host) is told in the app, and on Telegram when they linked it and turned reminders on: *Street Meals handed out 8 kg of your "Chicken biryani" to about 40 people in Kamalapur station.* From the second entry on, the totals follow: *So far 15 of 20 kg, to about 70 people in total.* A failed message never undoes the entry.

`201`: `{ "success": true, "message": "Distribution saved. We've let the donor know.", "data": <the outcome, as above> }`, where each of `data.distributions` is `{ _id, quantity, peopleServed, area, distributedOn, by: { _id, name }, at }`.

Errors: `400 VALIDATION_ERROR` with the reason (e.g. *Only totals are recorded: "recipientName" can't be sent.*) · `401` · `403 NOT_ALLOWED` for others who can see the outcome (the donor, admins, and the orphanage, which confirms what arrived instead) · `404` like reading · `409 NOT_DELIVERED_YET` · `409 NOTHING_LEFT` (all of the food is already recorded) · `409 NOT_ENOUGH_LEFT` (*Only 3.5 kg is left to record.*) · `409 TRY_AGAIN` (the outcome kept changing at the same moment; rare).

## For the event reports (#100)
`utils/foodOutcome.js` → `outcomeOf(delivery)` gives `{ category, unit, delivered, received, peopleServed, parts, remaining, status }` for one delivery record (a document or a lean object). This is the one place to read outcome numbers.

Confirming also fills the Assignment 03 fields the report reads today: `receipt.receivedQuantity` is what arrived, and `acceptanceStatus` is `disputed` when part is disputed, otherwise `accepted`. Those two can't show a partial acceptance (accepted 15 of 20 kg reads as 20 kg accepted), so the report should switch to `outcomeOf()`.
