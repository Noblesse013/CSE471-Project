# Food requests API (#26, #27)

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
| 409 `REQUEST_CHANGED` | It changed (or food was reserved) a moment ago: reload and try again |
