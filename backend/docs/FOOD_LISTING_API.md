# Surplus food posts API (#24)

Extra food a **donor** gives away, or a **host** shares from their own event.
All routes need login (`req.user` from the #8 session). Mounted at `/api/food-listings`.

| Method | Path | Who | What it does |
|---|---|---|---|
| POST | `/api/food-listings` | donor, host | Post extra food |
| GET | `/api/food-listings/mine?status=open` | donor, host | My posts, newest first (optional status filter) |
| GET | `/api/food-listings/:id` | anyone logged in | One post (coordinators see it through matching, #27) |
| PATCH | `/api/food-listings/:id` | the donor who posted it | Edit, only while nothing is reserved |
| POST | `/api/food-listings/:id/cancel` | the donor who posted it | Cancel, only while nothing is reserved. Body: `{ "reason": "..." }` (optional) |

## Posting food
```json
{
  "title": "Rice and beef curry",
  "description": "Cooked today, in foil trays",
  "quantity": 12,
  "unit": "kg",
  "dietaryTags": ["halal"],
  "pickupLocation": { "address": "House 12, Road 5, Gulshan, Dhaka", "lat": 23.7925, "lon": 90.4078 },
  "pickupStart": "2026-12-20T21:00:00+06:00",
  "pickupEnd": "2026-12-20T23:30:00+06:00",
  "eventId": "<optional: the event the food comes from>"
}
```
- `unit` comes from the shared list in `utils/units.js`. Counted units (`plate`, `box`, `meal_box`, …) need a **whole number**; `kg`, `g`, `litre` and `ml` can have decimals.
- `dietaryTags` come from the shared list in `utils/dietaryTags.js`. `"Halal"` or `"gluten free"` are cleaned up to the keys; unknown tags are rejected.
- `pickupLocation` needs `lat` and `lon`, because matching (#27) measures distance.
- The pickup window must end in the future, end after it starts, and be at most **72 hours** long.
- `eventId` (for "Share extra food" from #14) must point to a real event. The rule that the host owns that completed event comes with #23.
- The donor is always the logged-in user, never a field in the body.

## Statuses
`open` → `partially_reserved` → `reserved` (set by reservations, #28), or `cancelled`.
**`expired`** is never stored: a post shows as expired as soon as `pickupEnd` has passed, so it's always right without a background job.
Use `FoodListing.isExpired(listing)` in matching (#27) and reservations (#28), so everyone uses the same rule.

## Errors you may see
| Code | When |
|---|---|
| 401 `LOGIN_REQUIRED` | Not logged in |
| 403 `NOT_ALLOWED` | Role can't post food (vendor, coordinator, admin) |
| 403 `NOT_YOUR_LISTING` | Editing or cancelling someone else's post |
| 404 `LISTING_NOT_FOUND`, `EVENT_NOT_FOUND` | Unknown id |
| 409 `LISTING_RESERVED` | Some food is already reserved |
| 409 `LISTING_EXPIRED`, `LISTING_CANCELLED` | The post is closed |
| 409 `LISTING_CHANGED` | Someone reserved or changed it a moment ago: reload and try again |
