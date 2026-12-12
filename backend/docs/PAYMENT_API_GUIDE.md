# Payments: the shared SSLCOMMERZ sandbox checkout (#78) and backend verification (#79)

One checkout for every payment in the app: plans (#80), cash contributions (#97) and booking
deposits. It uses the **SSLCOMMERZ sandbox**, so **no real money** is charged.

## 1. Set up (free)
1. Create a sandbox store at https://developer.sslcommerz.com/registration/. The email (and the
   sandbox panel's "My Store Credentials") gives a **Store ID** and **Store Password**.
2. In `backend/.env` (never committed):
   ```
   SSLCOMMERZ_STORE_ID=...
   SSLCOMMERZ_STORE_PASSWORD=...
   BACKEND_URL=http://localhost:1024      # this backend, as the payer's browser reaches it
   CLIENT_URL=http://localhost:5173       # the React app (already used for CORS)
   ```
   `SSLCOMMERZ_BASE_URL` defaults to `https://sandbox.sslcommerz.com`; any non-sandbox host is
   refused (`503 PAYMENT_NOT_SET_UP`).
3. **IPN** (SSLCOMMERZ's server-to-server notice) can't reach `localhost`. Locally the payer's
   browser still brings the result back, which is enough. To try IPN, run a free tunnel such as
   `cloudflared tunnel --url http://localhost:1024` and set `BACKEND_URL` to its address.

Sandbox test payments: on the payment page pick a test card or mobile wallet; the sandbox page
lists the test numbers and OTP to use.

## 2. Taking a payment from a feature
```js
const checkout = require("../utils/checkout");

// Once, when the server starts (require the file from utils/paymentPurposes.js):
checkout.registerPurpose("contribution", {
  onPaid: async (payment) => { /* runs ONCE, after the backend verified the payment (#79) */ },
  returnPath: (payment) => "/events/..."      // where the result page links back to
});

// In the feature's own route, after checking what is being paid for:
const { url } = await checkout.startCheckout({
  user: req.user, purpose: "contribution", refId: contribution._id,
  amountBdt: 5000,                              // decided by the server, never by the browser
  rateUsed: null,                               // the USD -> BDT rate for USD prices (#77)
  productName: "Contribution to Rafi & Nabila Wedding"
});
res.json({ success: true, data: { url } });     // the frontend sends the browser to url
```
- Amounts: BDT 10 to 500,000 with at most 2 decimals (`400 AMOUNT_OUT_OF_RANGE` / `VALIDATION_ERROR`).
- A gateway that refuses or doesn't answer: `502 CHECKOUT_UNAVAILABLE`; the payment is kept as
  `failed` with the reason.
- Purposes: `subscription`, `contribution`, `booking_deposit`.
- Registered so far: `contribution` (#97, `utils/contributionPayments.js`): paying a cash or
  sponsorship pledge with `POST /api/events/:id/contributions/:contributionId/checkout`
  (`EVENT_API_GUIDE.md`, API 16). Its `onPaid` marks the pledge received; its `returnPath` is the event.

## 3. The Payment record (`models/Payment.js`)
`user`, `purpose`, `refId`, `amountBdt`, `currency` (BDT), `rateUsed`, `tranId` (unique, sent as
`tran_id`), `status` (`initiated` → `paid` | `failed` | `cancelled`), `gateway { sessionKey, valId,
bankTranId, cardType }`, `failureReason`, `paidAt`, `fulfilledAt` / `fulfillmentError` (whether the
purpose's `onPaid` step ran), and `callbacks` (each success/fail/cancel/ipn that reached us).

## 4. Routes (`/api/payments`)
| Method | URL | Who | What |
|---|---|---|---|
| POST | `/sslcommerz/success` | SSLCOMMERZ (the payer's browser) | Verifies it (below) and redirects (303) to `CLIENT_URL/payment/success?tran=…`, or `/payment/failed` if verification says no |
| POST | `/sslcommerz/fail` | SSLCOMMERZ | Marks an initiated payment `failed`, redirects to `/payment/failed?tran=…` |
| POST | `/sslcommerz/cancel` | SSLCOMMERZ | Marks an initiated payment `cancelled`, redirects to `/payment/cancelled?tran=…` |
| POST | `/sslcommerz/ipn` | SSLCOMMERZ's server | Verifies it; answers 200, or 502 when the validation API can't be reached so the gateway retries |
| GET | `/:tranId` | the payer (logged in) | `{ tranId, purpose, amountBdt, currency, status, failureReason, paidAt, createdAt, returnPath }`; anyone else's payment is 404 |

The gateway posts forms without our login cookie, so nothing in them is trusted except `tran_id`
and `val_id`. **A payment is never marked paid because the browser reached "success"**: the
backend asks SSLCOMMERZ's validation API first (#79). A paid payment is never changed by a later
fail or cancel post.

### Verification (#79, `checkout.verifyPayment`)
1. A success or IPN post with a `val_id` makes the backend call
   `GET /validator/api/validationserverAPI.php?val_id=…&store_id=…&store_passwd=…&v=1&format=json`.
2. The answer must have status `VALID` or `VALIDATED`, our `tran_id`, currency BDT and exactly the
   amount we asked for. Anything else marks the payment `failed` with the reason in `failureReason`
   (unless it is already paid).
3. A valid answer moves the payment from `initiated`/`failed`/`cancelled` to `paid` in **one atomic
   update**, saving `paidAt` (the gateway's `tran_date`, Dhaka time), `bankTranId` and `cardType`.
   Success and IPN often arrive together; only the one that wins the update continues, so the
   purpose's `onPaid` runs **once**. A payment cancelled in the browser but confirmed by SSLCOMMERZ
   is still recorded as paid, because the money arrived.
4. If `onPaid` throws, the payment stays `paid` (the money is real) and the error is kept in
   `fulfillmentError` for the team to look at; `fulfilledAt` stays empty.
5. If the validation API can't be reached, the payment stays `initiated`: the browser sees the
   "confirming" page, and the IPN answers 502 so SSLCOMMERZ sends it again later.

IPN can't reach `localhost`. Locally the browser's success post is enough, because the check is a
call **from** our server. To try IPN too, expose the backend with a free tunnel (for example
`cloudflared tunnel --url http://localhost:1024`), put the tunnel URL in `BACKEND_URL`, and set the
same `…/api/payments/sslcommerz/ipn` URL as the IPN URL in the sandbox dashboard.

### When the sandbox is down: the local test payment page
If `sandbox.sslcommerz.com` can't be reached, "Pay online" answers `502 CHECKOUT_UNAVAILABLE`. To keep
testing on your own computer, add this to `backend/.env` and restart the backend:

```
SSLCOMMERZ_MOCK=true
```

"Pay online" then opens a page served by this backend (`/api/payments/mock-gateway/:key`, marked
"LOCAL TEST PAYMENT PAGE") with three buttons: **Pay (succeeds)**, **Make the payment fail** and
**Cancel and go back**. Each sends the browser back to our normal success / fail / cancel callback,
and the normal server-side check (#79) asks the stand-in validation answer, which exists only after
**Pay** was pressed. So the payment record, the paid-once rule and the pledge being received all run
for real; only SSLCOMMERZ is replaced. The store keys aren't needed while it is on.

- It is **off** unless `SSLCOMMERZ_MOCK=true`, and **always off** when `NODE_ENV=production` or on
  Vercel, whatever the setting says. Never set it on a shared or deployed server.
- Each page works once; pages and answers live in memory, so a backend restart forgets them.
- Remove the line (or set it to anything else) to go back to the real sandbox.
- Code: `utils/mockGateway.js`; tests: `tests/mockGateway.test.js`.

## 5. Result pages (React)
`/payment/success`, `/payment/failed`, `/payment/cancelled` show what `GET /api/payments/:tranId`
says. While the server is still confirming a payment, the success page asks again every 3 seconds
for about half a minute. "Back" goes to the purpose's `returnPath`.

## 6. Tests
`tests/checkout.test.js` (#78) and `tests/verifyPayments.test.js` (#79): the gateway
(`sslcommerz.request`) is replaced, so tests never call SSLCOMMERZ. The #79 tests cover paid-once
with overlapping callbacks, wrong amount / tran_id / currency, invalid answers, a validation API that
is down, a cancelled-then-paid payment and an `onPaid` step that fails.
