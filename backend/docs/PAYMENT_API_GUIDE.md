# Payments: the shared SSLCOMMERZ sandbox checkout (#78)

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

## 3. The Payment record (`models/Payment.js`)
`user`, `purpose`, `refId`, `amountBdt`, `currency` (BDT), `rateUsed`, `tranId` (unique, sent as
`tran_id`), `status` (`initiated` → `paid` | `failed` | `cancelled`), `gateway { sessionKey, valId,
bankTranId, cardType }`, `failureReason`, `paidAt`, and `callbacks` (each success/fail/cancel/ipn
that reached us).

## 4. Routes (`/api/payments`)
| Method | URL | Who | What |
|---|---|---|---|
| POST | `/sslcommerz/success` | SSLCOMMERZ (the payer's browser) | Records it and redirects (303) to `CLIENT_URL/payment/success?tran=…` |
| POST | `/sslcommerz/fail` | SSLCOMMERZ | Marks an initiated payment `failed`, redirects to `/payment/failed?tran=…` |
| POST | `/sslcommerz/cancel` | SSLCOMMERZ | Marks an initiated payment `cancelled`, redirects to `/payment/cancelled?tran=…` |
| POST | `/sslcommerz/ipn` | SSLCOMMERZ's server | Records it; answers 200 (500 makes the gateway retry) |
| GET | `/:tranId` | the payer (logged in) | `{ tranId, purpose, amountBdt, currency, status, failureReason, paidAt, createdAt, returnPath }`; anyone else's payment is 404 |

The gateway posts forms without our login cookie, so nothing in them is trusted except `tran_id`
and `val_id`. **A payment is never marked paid because the browser reached "success"**: the
backend asks SSLCOMMERZ's validation API first (#79). A paid payment is never changed by a later
fail or cancel post.

## 5. Result pages (React)
`/payment/success`, `/payment/failed`, `/payment/cancelled` show what `GET /api/payments/:tranId`
says. While the server is still confirming a payment, the success page asks again every 3 seconds
for about half a minute. "Back" goes to the purpose's `returnPath`.

## 6. Tests
`tests/checkout.test.js`: the gateway (`sslcommerz.request`) is replaced, so tests never call
SSLCOMMERZ.
