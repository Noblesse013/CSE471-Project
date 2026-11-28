# Auth API (issue #8)

Accounts, sign-up, login and logout. All endpoints take and return JSON, using the same
`{ success, data }` / `{ success: false, error: { code, message } }` shape as the rest of `/api`.

## How a login works

1. Register or log in. The server sets an `utshob_sid` cookie (HttpOnly, SameSite=Lax, 7 days; Secure when `NODE_ENV=production`).
2. The browser sends that cookie with every later request. Pages call `fetch` with the default `credentials: "same-origin"`, so nothing else is needed.
3. On every request, `middleware/session.js` (`loadUser`) looks up the session and sets:
   - `req.user`: the Mongoose `User` document, or `null`
   - `res.locals.currentUser`: `{ _id, name, email, role, status }` for EJS views (for example the navbar), or `null`
4. Logout deletes the session from the database, so the old cookie stops working right away.

`loadUser` does not block anyone. Protecting pages and checking roles (redirect to login, 403 for the wrong role) is the access-control part of #8 and builds on `req.user`.

## Roles and status

| Role | Who | Status after sign-up |
| --- | --- | --- |
| `host` | Event Host | `active` |
| `vendor` | Restaurant, caterer, venue or planner | `pending` (until an admin verifies them, #20) |
| `donor` | Food Donor | `active` |
| `coordinator` | Orphanage / outreach coordinator | `pending` (until an admin verifies them, #20) |
| `admin` | Site admin | Cannot sign up. Create one with `npm run create-admin`. |

The lists are exported from `models/User.js` as `ROLES`, `PUBLIC_ROLES`, `ROLES_NEEDING_VERIFICATION` and `USER_STATUSES`.
Pending users can still log in. Features that need a verified account must check `req.user.status`.

## Endpoints

### `POST /api/auth/register`

```json
{ "name": "Tareq Sujat", "email": "tareq@example.com", "password": "at-least-8", "confirmPassword": "at-least-8", "role": "host" }
```

- `201` returns `{ user, redirectTo }` and logs the new user in.
- `400 VALIDATION_ERROR`: name not 2 to 80 characters, bad email, password not 8 to 128 characters, passwords don't match, or role not one of the public roles (including `admin`).
- `409 EMAIL_TAKEN`: the email is already registered. Emails are not case-sensitive.

### `POST /api/auth/login`

```json
{ "email": "tareq@example.com", "password": "at-least-8" }
```

- `200` returns `{ user, redirectTo }`. `redirectTo` is the role's dashboard, such as `/dashboard/host`. The mapping lives in `DASHBOARDS` in `controllers/authController.js`.
- `400 VALIDATION_ERROR`: email or password missing.
- `401 INVALID_CREDENTIALS`: "Incorrect email or password." Wrong email and wrong password get the same message.

### `POST /api/auth/logout`

Returns `200 { redirectTo: "/" }`, deletes the session and clears the cookie. It is safe to call when not logged in.

### `GET /api/auth/me`

Returns `200 { user }` for the logged-in user, or `401 AUTH_REQUIRED`.

## Example from a page

```js
const res = await fetch("/api/auth/login", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password })
});
const body = await res.json();
if (body.success) location.href = body.data.redirectTo;
else showError(body.error.message);
```

Send JSON, not a plain HTML form post. The server only reads JSON bodies, and that, together with the SameSite cookie, is what keeps other sites from posting to these endpoints for a logged-in user.

## Security notes

- Passwords are hashed with Node's built-in `scrypt` and a random salt per password (`utils/password.js`). The hash is never returned by queries unless asked for with `.select("+passwordHash")`.
- The cookie holds a random 256-bit token. Only its SHA-256 hash is stored in the `sessions` collection, and a TTL index removes expired sessions.
- Logging in replaces the browser's previous session.

## Scripts

```bash
# Create (or promote) an admin account
ADMIN_NAME="Site Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='a-long-password' npm run create-admin

# Demo Event Host accounts; they share the password in SEED_USER_PASSWORD (default "password123")
npm run seed
```
