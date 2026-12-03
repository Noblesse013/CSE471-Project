# Food requests API (#26)

An **approved coordinator** (an orphanage or a street outreach group) asks for food.
Mounted at `/api/food-requests`. Every route needs login, and only coordinators an admin approved (`status: "active"`) get in (`requireFoodRequester`, #23).

| Method | Path | What it does |
|---|---|---|
| POST | `/api/food-requests` | Ask for food |
| GET | `/api/food-requests/mine?status=pending` | My requests, newest first (optional status filter) |
| GET | `/api/food-requests/:id` | One of my requests |
| PATCH | `/api/food-requests/:id` | Edit, only while `pending` |
| POST | `/api/food-requests/:id/cancel` | Cancel, only while `pending`. Body: `{ "reason": "..." }` (optional) |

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

## Demo accounts
Until the admin approval page (#20) exists, run `npm run seed:food` for approved coordinators:
`hope.orphanage@example.com` (orphanage), `street.meals@example.com` (outreach), a still-pending `waiting.coordinator@example.com`, and the donor `food.donor@example.com`. New accounts use the demo password (see `AUTH_API_GUIDE.md`).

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
| 409 `REQUEST_CHANGED` | It changed (or food was reserved) a moment ago: reload and try again |
