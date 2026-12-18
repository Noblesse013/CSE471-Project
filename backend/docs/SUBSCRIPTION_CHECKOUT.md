# Buying a plan (#80)

Hosts buy or upgrade a plan through the shared SSLCOMMERZ sandbox checkout (#78). Plans and their
prices and limits are in `utils/plans.js` (#75). Prices are in USD; payments are in BDT at the
admin's exchange rate (#77). Who can buy is decision #91: **hosts only**.

## `POST /api/subscriptions/checkout`

| Caller | Result |
| --- | --- |
| Logged out | `401 AUTH_REQUIRED` |
| Vendor, donor, coordinator, collector, admin | `403 FORBIDDEN` |
| Host | `201` with the payment page to open |

Body: `{ "plan": "plus" | "pro" | "enterprise" }`. Nothing else is accepted: the browser never sends an amount.

- `starter`: `400 PLAN_IS_FREE` (no checkout).
- Unknown or missing plan: `400 UNKNOWN_PLAN`.
- Any other field: `400 VALIDATION_ERROR`.
- Checkout not configured: `503 PAYMENT_NOT_SET_UP` (from the shared checkout).

The amount is `priceUsd × current rate`, rounded to paisa, worked out on the server
(`usdToBdt` in `utils/exchangeRate.js`). The payment saves the rate it used (`rateUsed`); a later
rate change never changes it.

Response:

```json
{ "success": true, "data": { "url": "https://sandbox.sslcommerz.com/...", "tranId": "UTS-...", "plan": "plus", "amountBdt": 1800, "rateUsed": 120 } }
```

The browser opens `url`. Afterwards SSLCOMMERZ sends it back through the backend to the shared
result page (`/payment/success|failed|cancelled?tran=...`), which links back to `/plans`.

## The paid step

It runs only after the backend validated the payment with SSLCOMMERZ (#79), never because the
browser reached a success page. Code: `applyPlanPurchase` in `utils/subscriptionPayments.js`. The rules
are in one function, `decidePlanChange`:

| The host has | They buy | Result |
| --- | --- | --- |
| No running plan (Starter) | any paid plan | Starts now for 30 days |
| The same plan, still running | the same plan | Its `endsAt` moves 30 days later |
| A lower plan | a higher plan | Starts now for 30 days; the old one ends now (kept, `status: "expired"`). No proration |
| A higher plan | a lower paid plan | Scheduled: starts when the running plan (and anything already queued) ends, for 30 days. The running plan keeps working until then |

- Two running subscriptions never overlap. A queued (scheduled) plan moves to start after an
  upgrade or extension.
- Each checkout creates a `PlanPurchase` (`pending → applying → applied | failed`). The payment's
  `refId` is the purchase. One payment applies at most one purchase (unique `payment`).
- Repeated or simultaneous callbacks and IPNs apply it once. Two payments for one host are applied one
  at a time (a short per-user lock, `SubscriptionLock`).
- If the paid step fails, the payment stays `paid`: the checkout saves `fulfillmentError` on
  the payment, and the purchase is `failed` with the same `error`, for someone to review.
- An unpaid, failed, cancelled or not-validated payment changes nothing.
- Records are never deleted. Everything a host created stays readable whatever their plan.

## `GET /api/subscriptions/me` (any logged-in user)

```json
{
  "plan": { "key": "pro", "name": "Pro", "priceUsd": 25, "limits": { ... }, ... },
  "status": "active",
  "startsAt": "...", "endsOn": "...",
  "canBuyPlans": true,
  "usage": {
    "aiRequests": { "used": 4, "limit": 60, "resetsOn": "2027-01-01" },
    "activeEvents": { "used": 2, "limit": 5 }
  },
  "scheduled": { "plan": { "key": "plus", ... }, "startsAt": "...", "endsOn": "..." }
}
```

- `status: "free"` and the Starter plan when no subscription is running.
- `usage.aiRequests` comes from `aiUsage` (`utils/gemini.js`): this month's requests and the plan's limit.
- `usage.activeEvents` comes from `activeEventLimit` (`utils/activeEvents.js`): draft and published events whose date hasn't passed, and the plan's limit.
- `scheduled` is the next plan that hasn't started yet (a downgrade), or `null`.

## Plan expiry (#81)

- Nothing is deleted or hidden when a plan ends: events, reports, contributions, bookings and food records stay readable. `Subscription.currentFor` already treats a plan past `endsAt` as Starter, so only NEW limited actions follow Starter limits.
- `GET /api/cron/plan-expiry` (header `Authorization: Bearer $CRON_SECRET`, same secret as #87; daily in `vercel.json`) marks ended `active` subscriptions `expired` with one conditional update each; repeats and simultaneous runs change nothing. Scheduled plans (`startsAt` in the future) are left alone.
- A user left on Starter gets one "Your plan ended" bell notification; a running plan ending within 3 days gets one reminder (`reminderSentAt`), unless a scheduled plan starts when it ends. A failed notification never fails the job.
