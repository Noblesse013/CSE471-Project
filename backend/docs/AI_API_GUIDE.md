# AI help for hosts (#88)

Gemini suggests; the host decides. AI never changes an event by itself: every AI feature stores
**suggestions**, and the host **applies** or **discards** each one.

- Only `host` accounts, and only for their own events (another host's event or suggestion answers `404`).
- `GEMINI_API_KEY` lives in `backend/.env` only. Without it, AI buttons answer `503 AI_NOT_SET_UP`.
- Tests never call Gemini: they replace `gemini.callGemini` (see `tests/gemini.test.js`).
- Gemini is sent only what the feature needs: the kind of event, the division, numbers, the menu.
  Never the event title, guest names, emails or phone numbers.

## The monthly AI request limit (#68)

Every click on an AI button is **one AI request**. The plan sets how many a host gets per Dhaka
calendar month: Starter 10, Plus 30, Pro 60, Enterprise 100 (`utils/planCheck.js`, which uses the
shared plan check #76 once it is merged; until then everyone is on Starter).

- `GET /api/ai/usage` → `{ used, limit, resetsOn }`.
- Over the limit: `403 PLAN_LIMIT_REACHED` ("You've used all 30 AI requests in your plan this month…").
- A request where Gemini fails (`502 AI_UNAVAILABLE`) or gives an answer that fails the checks
  (`502 AI_BAD_ANSWER`) is **not** counted.

## Suggestions (#69)

| Method | URL | Purpose |
|---|---|---|
| GET | `/api/ai/suggestions?event=<id>&status=pending` | One event's suggestions, newest first |
| GET | `/api/ai/suggestions/:id` | One suggestion |
| POST | `/api/ai/suggestions/:id/apply` | Apply it: `{ suggestion, event, changed }` |
| POST | `/api/ai/suggestions/:id/discard` | Discard it. Nothing changes. |

A suggestion has `kind` (`budget`, `food_plan`, `wording`, `template`), `before` (the values now),
`changes` (what applying sets), `note` (AI's reason), `output` (AI's checked answer) and `status`
(`pending` → `applied` or `discarded`, both final).

- Applying uses the **same rules as a manual edit** (`editEvent`, `saveInvitation`). A refused change
  keeps the suggestion pending and answers the same error as the edit form would.
- If the event changed since the suggestion was made: `409 SUGGESTION_OUTDATED` ("Ask AI again").
- Applied or discarded already: `409 SUGGESTION_APPLIED` / `SUGGESTION_DISCARDED`.
- `changed: false` when the event already had AI's values (nothing was saved).
- Suggestions offered side by side share a `batch`. Applying one discards the rest of its batch.

## Compare budget options (#71)

`POST /api/events/:id/ai/budget-options` (no body) → `201 { suggestions, usage }`

- The number of options follows the plan: **Starter 1, Plus 2, Pro 5, Enterprise 10**. All of
  them come from one AI request.
- Each option is a `budget` suggestion. `output` is `{ label, total, categories, reason }`;
  applying it sets the event's `budget` to `total`.
- `categories` use the expense categories: `food`, `venue`, `decoration` and `other` are required,
  `transport` and `entertainment` optional. Every amount is a positive BDT amount with at most 2
  decimal places, and the categories must add up exactly to `total`. Any other answer is refused
  (`502 AI_BAD_ANSWER`, not counted).
- Gemini is told the event type, division, guest count and expected headcount, the current budget,
  the menu with prices, the estimated food cost and what has been spent so far, by category.
- Completed or cancelled events: `409 EVENT_LOCKED`, before AI is asked.

## Improve food planning (#72)
`POST /api/events/:id/ai/food-plan` (no body) → `201 { suggestion, usage }`

- AI plans how much of each dish to make for the **planning headcount** — the same headcount as the
  food plan (#14): confirmed guests and maybe-guests, each with the people they bring.
- The answer is one `food_plan` suggestion. `output` is
  `{ headcount, summary, items, newDishes }`:
  - `items`: every menu dish exactly once — `{ dish, unit, quantity, portionPerGuest, nowPlanned, reason }`.
    `quantity` is in the dish's own unit (AI may answer in g for a kg dish; it is converted and
    rounded up like any plan). `nowPlanned` is what the menu plans today, for the "now → AI" view.
  - `newDishes`: at most 5, and only for a diet that no menu dish covers —
    `{ name, category, unit, quantity, portionPerGuest, unitPrice, dietaryTags, reason }`.
- `changes` is `{ menu }`, the whole menu with the new portions per guest (and any new dishes).
  Applying it is the normal menu edit (same validation), planned for `output.headcount`, so the
  menu ends up with exactly the quantities shown.
- The diets that must be covered are the host's diets for the event plus every diet a guest who is
  coming (yes or maybe) asked for. After the plan every one of them must be served by at least one
  dish. An answer that misses a dish, lists one twice, uses a unit that doesn't fit the dish, gives
  an unreasonable amount, or leaves a diet uncovered is refused (`502 AI_BAD_ANSWER`, not counted).
- Gemini is told the event type, the headcount and how it was worked out, the RSVP counts, the
  diets with how many people need each, and the menu with units, prices and diet tags. Never the
  title, guest names or contacts.
- Errors before AI is asked: `409 MENU_EMPTY` (no dishes yet), `409 NO_GUESTS_TO_PLAN` (headcount
  is 0), `409 EVENT_LOCKED` (completed or cancelled).

## AI invitation wording (#73)
`POST /api/events/:id/ai/invitation-wording` with `{ tone, language? }` → `201 { suggestion, usage }`

- `tone`: `formal`, `friendly` or `festive` (required). `language`: `en` (default) or `bn` (Bangla).
- The invitation must have been saved once (it holds the RSVP deadline): otherwise
  `409 INVITATION_NOT_SET_UP`, before AI is asked. AI improves the saved message.
- The RSVP deadline must still be in the future: otherwise `409 RSVP_DEADLINE_PASSED`
  ("update it before asking AI"), before AI is asked and without using a request. A past deadline
  would make the suggestion impossible to apply through `saveInvitation`.
- AI answers `{ title, message }`. The suggestion (kind `wording`) has
  `output { title, message, text, tone, language }` and `changes { message: text }`, where `text` is
  the title, a blank line, then the message. Applying replaces only the invitation message; the
  design, cover picture and RSVP deadline stay as they are.
- **The date, time and venue always come from the event.** The message must use `{date}` and
  `{venue}` (filled in for guests like any placeholder), and AI's text may not contain a date, a
  day of the week, a month (English or Bangla calendar), a year, a clock time, or words like
  today/tomorrow (English and Bangla). The only time of day it may name is the part of the day the
  event is really in (morning, afternoon, evening or night, in Dhaka time).
- The same limits as the invitation editor: the whole text 10 to 1000 characters, only the known
  placeholders. The title is 3 to 80 characters with no placeholders. No HTML or markdown.
  Any other answer is refused (`502 AI_BAD_ANSWER`, not counted).
- Gemini is told the event type, division, expected guests, the part of the day, the tone and
  language, and the saved message. Never the title, venue, date, guest names or contacts.
- Completed or cancelled events: `409 EVENT_LOCKED`. A body field other than tone/language: `400`.

## AI invitation designs (#74)
`POST /api/events/:id/ai/invitation-design` (no body) → `201 { suggestion, usage }`

- AI picks a `template`, a colour `palette` and a `font`, **only by id from the app's own lists**
  (templates in `models/Event.js`; palettes and fonts in `utils/invitationDesign.js`). Any other
  id is refused (`502 AI_BAD_ANSWER`, not counted). Anything else in the answer (HTML, CSS, colour
  codes) is never read, stored or shown; the reason may not contain any either.
- Every palette keeps the heading, message and date/venue text at a contrast of at least 4.5:1 with
  its background (WCAG AA), checked in `tests/aiDesign.test.js` and by
  the frontend's `lib/events.test.js`, which also checks its copy of the list matches the server's.
- The suggestion (kind `template`) has `changes { template, palette, font }`, `before` with the
  current three (`null` = the template's own), `output { template, palette, font, reason }`, and
  the reason as its `note`. Applying changes only the design; the text, cover picture and RSVP
  deadline stay. The host can also pick colours and font by hand in the invitation editor.
- The invitation must have been saved once and its RSVP deadline must still be in the future:
  otherwise `409 INVITATION_NOT_SET_UP` / `409 RSVP_DEADLINE_PASSED`, before AI is asked and
  without using a request. Completed or cancelled events: `409 EVENT_LOCKED`.
- Gemini is told the event type, division, expected guests, the part of the day, whether there is
  a cover picture, the current design and the allowed lists. Never the title, venue, text or guests.
