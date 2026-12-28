# Utshob (উৎসব)

Utshob is a web app for planning events in Bangladesh. It also makes sure the food left over afterwards reaches people who need it.

Hosts plan events and book vendors. When there is surplus food, donors post it. Orphanages and street outreach groups request it, and collectors carry it. The app then records what happened to every portion after delivery.

Built for the CSE471 (System Analysis and Design) course project.

## Who uses it

| Role | What they do |
|---|---|
| **Host** | Plans events, budgets the menu, finds vendors, asks for quotations, and shares leftovers |
| **Vendor** | Lists packages and availability, answers quotation requests, and uploads business documents |
| **Food donor** | Posts surplus food, follows its pickup, and sees its history and impact |
| **Coordinator** (orphanage or street outreach) | Requests food, reserves posts, arranges pickups, and records what arrived or was handed out |
| **Collector** | Sees today's pickups and updates each one until it is delivered |
| **Admin** | Verifies vendors and coordinators, reviews outcome corrections, and sees the overview |

Vendors and coordinators must be verified by an admin before they can use their accounts.

## Features

**Event planning**
- Events with guests, budget, menu planning and organizers
- Vendor search by location, packages, availability and quotations
- AI help for wording and planning (Gemini, optional)
- Plans and payments through the SSLCOMMERZ **sandbox** (no real money)

**Surplus food**
- Food posts with dietary tags and units; food requests that are matched to nearby posts by distance
- Reservations and pickup coordination: assign a collector, track the status, report delays
- Notifications in the app and on Telegram, with pickup reminders

**After delivery (food outcomes)**
- Orphanages confirm what arrived. Partial acceptance, unsafe food and disputes are recorded separately.
- Street outreach groups record handouts as totals only: no names, phone numbers or photos.
- Shortages and disposal are recorded with a reason.
- Corrections and destination changes are sent to an admin, who reviews them before anything changes. Food rejected as unsafe is never reassigned.
- One balance rule keeps every amount accounted for:
  `delivered = shortage + accepted + handed out + unsafe + disputed + thrown away + sent elsewhere + remaining`
- Each role sees only its own history, with search and filters. Donors also get a **My impact** page.

## Tech stack

| Part | Built with |
|---|---|
| Frontend | React 19, React Router, Vite, Tailwind CSS |
| Backend | Node.js, Express (MVC), Mongoose |
| Database | MongoDB (Atlas) |
| Optional services | Telegram Bot API, Cloudinary (uploads), Google Gemini (AI help), SSLCOMMERZ sandbox (payments) |

## Getting started

You need **Node.js 20 or newer** and a **MongoDB** connection string, from Atlas or a local server.

1. Copy the settings file and fill in at least `MONGODB_URI`:
   ```
   cd backend
   cp .env.example .env
   ```
   Every other setting is optional and explained in [`backend/.env.example`](backend/.env.example). Never commit `.env`.

2. From the project folder, start everything with one command:
   ```
   node start-demo.js
   ```
   It checks your setup, installs packages if needed, and starts the backend (port 1024 by default) and the frontend (http://localhost:5173). Press **Ctrl+C** once to stop both.

To start fresh with demo accounts and data instead, run `node start-demo.js --reset`.

### Running the parts yourself

```
cd backend && npm install && npm run dev      # API on PORT (default 1024)
cd frontend && npm install && npm run dev     # app on http://localhost:5173
```

### Demo data

| Command (in `backend/`) | What it adds |
|---|---|
| `npm run seed:all` | Demo accounts and data for every feature, with open food posts and requests for at least the next 2 weeks (`-- --reset` to start over) |
| `npm run seed:showcase` | Surplus food that stays open for at least 2 weeks, with pickups in every after-delivery state |
| `npm run create-admin` | An admin account from `ADMIN_NAME`, `ADMIN_EMAIL` and `ADMIN_PASSWORD` |

Demo accounts use the password in `SEED_USER_PASSWORD` (default `password123`).

The seeded food is ordinary data, not hardcoded. It is stored in the database under the same rules as food a user posts. Each post's pickup window is at most 72 hours, so the donor gets one post after another, and each request's deadline is within 30 days. Nothing is reserved, so you can edit, cancel or delete any of it in the app. Running the seed again adds posts so the food reaches 2 weeks ahead again, and keeps what you changed.

## Tests

```
cd backend && npm test                   # API tests on an in-memory MongoDB
cd frontend && npm test && npm run lint  # page logic tests and lint
cd frontend && npm run build             # production build
```

The backend tests never touch a real database, Telegram, email or payment gateway.

## Project structure

```
backend/
  models/        Mongoose schemas
  controllers/   request handlers
  routes/api/    the JSON API, mounted at /api
  utils/         shared rules (e.g. the food outcome balance, history, notifications)
  middleware/    login and role checks
  scripts/       seeds and the admin creator
  tests/         node:test suites
frontend/src/
  pages/         one file per screen
  components/    shared pieces (forms, cards, dashboards)
  lib/           API calls and page logic, with their tests
start-demo.js    one-command start for demos
```

## License

[MIT](LICENSE)
