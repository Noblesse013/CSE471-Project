# UTSHOB frontend

React app (Vite + Tailwind CSS + React Router) for the UTSHOB backend in `../backend`.

## Setup

```bash
cd frontend
npm install
cp .env.example .env     # set VITE_API_URL to your backend, e.g. http://localhost:1024
npm run dev              # http://localhost:5173
```

Run the backend at the same time (`cd backend && npm run dev`). The backend only answers browsers coming from `CLIENT_URL` in `backend/.env` (default `http://localhost:5173`), so the dev server always uses port 5173.

## Structure

```text
src/main.jsx        Starts React and the router
src/App.jsx         The list of pages (routes)
src/pages/          One file per page
src/components/     Pieces shared by several pages
src/lib/api.js      The only place that calls the backend
src/index.css       Tailwind
```

## Rules

- **Call the backend only through `api()` from `src/lib/api.js`.** It always sends the login cookie (`credentials: 'include'`). It also turns error responses into an `ApiError` with `status`, `code` and `message`, so you can show the backend's message next to the right field.
- Style with Tailwind classes. Don't add separate CSS files.
- Add new pages to `src/App.jsx`.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the dev server with hot reload |
| `npm run build` | Build for production into `dist/` |
| `npm run lint` | Check the code with oxlint |
| `npm run preview` | Serve the production build locally |
