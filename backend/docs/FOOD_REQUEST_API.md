# Food requests API (#26, #27, #28)

An **approved coordinator** (an orphanage or a street outreach group) asks for food.
Mounted at `/api/food-requests`. Every route needs login, and only coordinators an admin approved (`status: "active"`) get in (`requireFoodRequester`, #23).

| Method | Path | What it does |
|---|---|---|
| POST | `/api/food-requests` | Ask for food |
| GET | `/api/food-requests/mine?status=pending` | My requests, newest first (optional status filter) |
| GET | `/api/food-requests/:id` | One of my requests |
| PATCH | `/api/food-requests/:id` | Edit, only while `pending` |
| POST | `/api/food-requests/:id/cancel` | Cancel, only while `pending`. Body: `{ "reason": "..." }` (optional) |
| GET | `/api/food-requests/:id/matches` | Food posts that suit this request, best first (#27) |
| POST | `/api/food-listings/:id/reserve` | Reserve food from a post for one of my requests (#28) |
| GET | `/api/reservations/mine?requestId=…&status=active` | My reservations, newest first, each with its post (#28) |
| POST | `/api/reservations/:id/cancel` | Cancel a reservation; the food goes back to the post (#28) |

## Asking for food
```json
{
  "quantity": 20,
  "unit": "kg",
  "dietaryNeeds": ["halal"],
  "location": { "address": "Hope Orphanage, Road 3, Mirpur 10, Dhaka", "lat": 23.8069, "lon": 90.3687 },
  "deadline": "2026-12-20T13:00:00+06:00",
  "peopleToServe": 60,
  "notes": "Lunch for the children"
}
```
- `unit` and `dietaryNeeds` use the **same shared lists** as food posts (`utils/units.js`, `utils/dietaryTags.js`), so matching (#27) can compare them. Counted units need a whole number.
- `location` needs `lat` and `lon`: matching measures the distance.
- `deadline` must be in the future and at most **30 days** ahead. Send it with the `+06:00` offset (Dhaka time).
- `peopleToServe` (whole number) and `notes` (up to 500 characters) are optional. Send `peopleToServe: null` to clear it.
- The coordinator is always the logged-in user, never a field in the body.

## Who sees what
Coordinators only see **their own** requests. Someone else's request answers **404**, like a missing one, so other organisations' needs and addresses aren't revealed.

## Statuses
`pending` → `matched` (food reserved for it, #28) → `fulfilled` (Module 2), or `cancelled`.
**`expired`** is never stored: a pending or matched request shows as expired once its `deadline` has passed. Use `FoodRequest.isExpired(request)` in matching (#27) and reservations (#28).

Edit and cancel only work while the request is **pending**. Once food is reserved for it, it is locked so the reservation stays correct.

## Matching (#27)
`GET /api/food-requests/:id/matches` works for your own request while it is `pending` or `matched` (otherwise `409 REQUEST_CLOSED`). All rules live in **`utils/matching.js`**.

**Step 1, hard filters.** A post is never suggested, not even at the bottom, if:
- it is cancelled, fully reserved or expired (`FoodListing.isExpired`)
- it is missing **any** of the request's dietary needs. Vegan food also counts as vegetarian and dairy-free; nothing else is assumed.
- its unit can't be compared (kg ↔ g and litre ↔ ml are converted; plates only match plates)
- its pickup window starts after the request's deadline
- it is more than **15 km** away (set `MATCH_MAX_DISTANCE_KM` in `.env` to change it), or has no coordinates
- it is the coordinator's own post

**Step 2, score** (0–100): 40% closeness, 40% how much of the need it covers, 20% how soon its pickup ends (so food isn't wasted). Equal scores are ordered by the earlier pickup start. At most 20 are returned.

```json
{
  "success": true,
  "count": 1,
  "maxDistanceKm": 15,
  "data": [{
    "listing": { "_id": "...", "title": "Chicken biryani", "remainingQuantity": 30, "unit": "kg", "...": "the post, as /api/food-listings returns it" },
    "score": 94.6,
    "distanceKm": 1.43,
    "availableQuantity": 30,
    "coversNeed": true,
    "reasons": ["1.4 km away", "Halal", "20 of 20 kg (all you need)", "pickup until 20 Dec, 9:00 pm"]
  }],
  "skipped": [{ "reason": "diet", "count": 2, "message": "doesn't fit your dietary needs" }]
}
```
- `availableQuantity` is in the **request's** unit (15000 g shows as 15 kg).
- `skipped` counts the open posts each filter left out, so the page can explain an empty list.
- The list can be a moment out of date: someone else may reserve first. Reserving (#28) checks again.

## Reserving food (#28)
```json
POST /api/food-listings/<postId>/reserve
{ "requestId": "<one of my open requests>", "quantity": 10 }
```
- `quantity` is in the **post's** unit (whole numbers for counted units). It may be at most what's left on the post, and at most what the request still needs. 500 g on a kg request counts as 0.5 kg.
- The post must still suit the request: the same `checkMatch()` as the suggestions. Expired posts can't be reserved.
- The answer has the new `reservation`, the `listing` (with `remainingQuantity` and `reservedQuantity`) and the `request` (with `reservedQuantity` and `stillNeeded`).
- Statuses update on their own. A post becomes `partially_reserved`, then `reserved` at 0 left. A request becomes `matched`, which locks it against edits (#26).

**Never over-reserved, even at the same moment.** Each step is **one conditional database update**, never "read, check, save":
1. Add the amount to the request, **only if** it still needs that much.
2. Take it off the post, **only if** that much is still there.
3. Create the reservation.

If step 2 or 3 fails, the earlier steps are given back, so food never disappears. No transactions are needed, so it works on the in-memory test database too. The tests send 10 reservations of 5 kg at once to a 30 kg post: exactly 6 succeed and 0 kg is left.

**Cancelling** flips the reservation from `active` to `cancelled` in one step, so only one call can win and the food is returned **exactly once**. The post goes back to `open` (or `partially_reserved`), and the request goes back to `pending` once nothing is reserved for it. Allowed for the coordinator who reserved it.

The same coordinator may reserve from the same post more than once; each reservation is listed separately.

## Demo accounts
Until the admin approval page (#20) exists, run `npm run seed:food` for approved coordinators:
`hope.orphanage@example.com` (orphanage), `street.meals@example.com` (outreach), a still-pending `waiting.coordinator@example.com`, and the donor `food.donor@example.com`, plus an open 30 kg halal biryani post near Hope Orphanage so there is something to match. New accounts use the demo password (see `AUTH_API_GUIDE.md`).

## Errors you may see
| Code | When |
|---|---|
| 401 `LOGIN_REQUIRED` | Not logged in |
| 403 `NOT_ALLOWED` | Not a coordinator |
| 403 `ACCOUNT_NOT_APPROVED` | A coordinator still waiting for (or refused) admin approval |
| 400 `VALIDATION_ERROR` | A field is missing or wrong; the message names it |
| 404 `REQUEST_NOT_FOUND` | Unknown id, or someone else's request |
| 409 `REQUEST_MATCHED` | Food is already reserved for it |
| 409 `REQUEST_EXPIRED`, `REQUEST_CANCELLED`, `REQUEST_FULFILLED` | The request is closed |
| 409 `REQUEST_CLOSED` | Matches for a request that is cancelled, expired or fulfilled |
| 409 `NOT_ENOUGH_FOOD` | Someone reserved first: the message says how much is left |
| 409 `MORE_THAN_NEEDED` | More than the request still needs |
| 409 `NOT_A_MATCH` | The post doesn't suit the request (diet, unit, time, distance…) |
| 409 `LISTING_EXPIRED`, `LISTING_CANCELLED` | The post is closed |
| 404 `RESERVATION_NOT_FOUND` | Unknown id, or someone else's reservation |
| 409 `RESERVATION_CANCELLED` | Cancelling twice |
| 409 `REQUEST_CHANGED` | It changed (or food was reserved) a moment ago: reload and try again |
