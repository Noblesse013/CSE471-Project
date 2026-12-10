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
