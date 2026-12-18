# Plans and subscriptions (#75)

Four monthly plans. Everyone starts on **Starter**; only **hosts** buy plans (decision #91).
Prices are in USD; payments are charged in BDT at the admin's rate (#77). Buying a plan is #80.

| Plan | Price | Active events | AI requests / month | Budget options per event | Also |
|---|---|---|---|---|---|
| Starter | free | 1 | 10 | 1 | equal splits, basic contributions, on-screen reports |
| Plus | $15 | 3 | 30 | 2 | custom splits, sponsorship offers, Telegram reminders, downloadable reports |
| Pro | $25 | 5 | 60 | 5 | everything in Plus, sponsorship fulfilment, detailed reports |
| Enterprise | $45 | 10 | 100 | 10 | everything in Pro, consolidated reports |

## One table only
The table above lives in `utils/plans.js` and nowhere else. Features never copy a number from it:
they ask the shared plan check (#76, `utils/planLimits.js`).

| Kind | Keys |
|---|---|
| limits | `activeEvents`, `aiRequestsPerMonth`, `budgetOptionsPerEvent` |
| benefits | `customSplits`, `sponsorshipOffers`, `telegramReminders`, `downloadableReports` (Plus), `sponsorshipFulfilment`, `detailedReports` (Pro), `consolidatedReports` (Enterprise) |

Each plan includes the benefits of the plans below it.

## Subscription records (`models/Subscription.js`)
`user`, `plan` (`plus` / `pro` / `enterprise`), `status` (`active` / `expired`), `startsAt`,
`endsAt` (startsAt + 30 days when left out), `payment` (the checkout payment, or null).

- **No current record means Starter.** Starter never has a record.
- A record counts only while `status` is `active` and now is between `startsAt` and `endsAt`.
  Once `endsAt` passes it counts as ended, even before its status is set to `expired`.
- `Subscription.currentFor(userId)` returns the record that counts now, or null.

## Endpoints

### `GET /api/plans` (no login needed)
Every plan, cheapest first.
```json
{ "success": true, "data": [
  { "key": "starter", "name": "Starter", "priceUsd": 0,
    "limits": { "activeEvents": 1, "aiRequestsPerMonth": 10, "budgetOptionsPerEvent": 1 },
    "benefits": [], "features": ["Equal splits", "Basic contributions", "On-screen reports"] },
  { "key": "plus", "name": "Plus", "priceUsd": 15, "...": "..." }
] }
```

### `GET /api/subscriptions/me` (any logged-in account)
The current plan and when it ends.
```json
{ "success": true, "data": {
  "plan": { "key": "pro", "name": "Pro", "priceUsd": 25, "limits": { "...": "..." }, "benefits": ["..."], "features": ["..."] },
  "status": "active",
  "startsAt": "2026-12-01T00:00:00.000Z",
  "endsOn": "2026-12-31T00:00:00.000Z",
  "canBuyPlans": true
} }
```
With no current subscription: `plan` is Starter, `status` is `"free"`, and `startsAt` and `endsOn` are
`null`. `canBuyPlans` is true for hosts only.

| Status | Code | When |
|---|---|---|
| 401 | `AUTH_REQUIRED` | not logged in |
