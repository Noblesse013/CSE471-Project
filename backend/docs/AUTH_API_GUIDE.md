# Auth API (issue #8)

Accounts, sign-up, login and logout. All endpoints take and return JSON, using the same
`{ success, data }` / `{ success: false, error: { code, message } }` shape as the rest of `/api`.

## How a login works

1. Register or log in. The server sets an `utshob_sid` cookie (HttpOnly, SameSite=Lax, 7 days; Secure when `NODE_ENV=production`).
2. The browser sends that cookie with every later request. The React app runs on another port, so every `fetch` to the API needs `credentials: "include"` (see the example below).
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
| `coordinator` | Orphanage or outreach coordinator. Must also send `coordinatorType`: `orphanage` or `outreach`. | `pending` (until an admin verifies them, #20) |
| `admin` | Site admin | Cannot sign up. Create one with `npm run create-admin`. |

The lists are exported from `models/User.js` as `ROLES`, `PUBLIC_ROLES`, `ROLES_NEEDING_VERIFICATION`, `USER_STATUSES` and `COORDINATOR_TYPES`.
`coordinatorType` is `null` for everyone except coordinators.
Pending users can still log in. Features that need a verified account must check `req.user.status`.

## Endpoints

### `POST /api/auth/register`

```json
{ "name": "Tareq Sujat", "email": "tareq@example.com", "password": "at-least-8", "confirmPassword": "at-least-8", "role": "host" }
```

Coordinators add `"coordinatorType": "orphanage"` or `"outreach"`.

- `201` returns `{ user, redirectTo }` and logs the new user in.
- `400 VALIDATION_ERROR`: name not 2 to 80 characters, bad email, password not 8 to 128 characters, passwords don't match, role not one of the public roles (including `admin`), or a missing or wrong `coordinatorType`.
- `409 EMAIL_TAKEN`: the email is already registered. Emails are not case-sensitive.

### `POST /api/auth/login`

```json
{ "email": "tareq@example.com", "password": "at-least-8" }
```

- `200` returns `{ user, redirectTo }`. `redirectTo` is the role's dashboard, such as `/dashboard/host`. The mapping lives in `DASHBOARDS` in `controllers/authController.js`.
- `400 VALIDATION_ERROR`: email or password missing.
- `401 INVALID_CREDENTIALS`: "Incorrect email or password." Wrong email and wrong password get the same message.
- `429 TOO_MANY_ATTEMPTS`: 10 failed logins from one IP address within 15 minutes. Logins are blocked for that address until the window ends. Successful logins don't count. The count is kept in memory, so restarting the server clears it.

### `POST /api/auth/logout`

Returns `200 { redirectTo: "/" }`, deletes the session and clears the cookie. It is safe to call when not logged in.

### `GET /api/auth/me`

Returns `200 { user }` for the logged-in user, or `401 AUTH_REQUIRED`.

## The profile (`/api/account`, login needed)

Every user (`toPublic()`, also in login and `/me`) now has:

| Field | What |
| --- | --- |
| `accountId` | `UT-` and 6 characters (no 0/O, 1/I/L, 5/S). Set once by the server, never changes. For support. |
| `username` | Unique, 3–30 of `a-z 0-9 . _`, starting and ending with a letter or number, no `..`/`__`, not reserved (`admin`, `support`, `utshob`…). Starts as the email's name part (`event.host`), numbered if taken (`event.host2`); the person can change it. |
| `phone` | `""` or `+<digits>`. `01712-345678` is stored as `+8801712345678`; other countries need their `+code`. |
| `avatarUrl` | The profile photo's link, or `null` (the site shows initials). The storage id is never sent. |

Accounts made before this get `accountId` and `username` on their next login or `/me` (or with `node scripts/assignReadableIds.js`).

| Method and path | What |
| --- | --- |
| `PATCH /api/account` `{ name?, username?, phone? }` | Saves them. Any other field (email, role, accountId…) is `400`. A taken username is `409 USERNAME_TAKEN`. |
| `GET /api/account/username?username=` | `{ username, available, problem }` for the live check while typing. |
| `POST /api/account/password` `{ currentPassword, newPassword, confirmPassword }` | A wrong current password is `400 WRONG_PASSWORD`; 5 failed tries per account in 15 minutes is `429`. On success every other session ends and this browser gets a new one. |
| `POST /api/account/photo` (multipart `photo`, JPG/PNG/WebP, 2 MB) | Replaces the photo; the old file is deleted from Cloudinary. |
| `DELETE /api/account/photo` | Removes it. |

## Calling it from React

The API only answers browsers from the origins in `CLIENT_URL` (default `http://localhost:5173`, the Vite dev server; comma-separate several).
Every request must include `credentials: "include"`, or the browser won't send or save the login cookie.

```js
const API = "http://localhost:1024"; // your backend PORT

const res = await fetch(`${API}/api/auth/login`, {
  method: "POST",
  credentials: "include",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ email, password })
});
const body = await res.json();
if (body.success) navigate(body.data.redirectTo);
else setError(body.error.message);
```

Send JSON, not a plain HTML form post. The server only reads JSON bodies. Together with the CORS origin list and the SameSite cookie, this keeps other sites from posting to these endpoints for a logged-in user.
The cookie is SameSite=Lax. That works because `localhost:5173` and `localhost:<PORT>` count as the same site. If the app and the API are ever deployed on different domains, the cookie settings will need to change.

## Security notes

- Passwords are hashed with Node's built-in `scrypt` and a random salt per password (`utils/password.js`). The hash is never returned by queries unless asked for with `.select("+passwordHash")`.
- The cookie holds a random 256-bit token. Only its SHA-256 hash is stored in the `sessions` collection, and a TTL index removes expired sessions.
- Logging in replaces the browser's previous session.
- `npm run create-admin` logs out every existing session of the account it promotes or resets. Each session stores the user's `sessionVersion` from when it was created, and a reset raises that number in the same write as the new password. Older sessions are refused from then on, even if deleting them fails or a login was halfway through during the reset. A future "change password" feature should raise `sessionVersion` the same way.

## Scripts

```bash
# Create (or promote) an admin account
ADMIN_NAME="Site Admin" ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='a-long-password' npm run create-admin

# Demo Event Host accounts. They share the password in SEED_USER_PASSWORD, or "password123" if it isn't set.
npm run seed
```
