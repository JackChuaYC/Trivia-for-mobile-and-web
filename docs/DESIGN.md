# Jackpardy — Design Notes

Human-readable record of the design and the reasoning behind it. Pairs with the
machine-read steering file at `.kiro/steering/project.md`.

## Content model (Option A)

Content is a **flat, reusable library** decoupled from how a game arranges it.

```
Category 1───* Question          (the reusable library: tag + clues)

JackpardyBoard 1───* BoardSlot *───1 Question
                       (arrangement: places a question at column/row with a value)
```

- A `Question` lives once in the library and is **referenced** by board slots — not
  copied. Editing it updates every board that uses it.
- A `BoardSlot` carries the per-board facts: which column/row, the point `value`,
  and whether it's a Daily Double. So the same question can be worth different
  amounts on different boards.
- Deleting a question that's still on a board is **blocked** (DB `onDelete: Restrict`,
  surfaced as HTTP 409). Remove it from boards first.
- Each board position is unique (`@@unique([boardId, column, row])`); placing two
  questions in one cell returns HTTP 409.

Why Option A over nesting questions inside one board: multiple game modes are
planned, and a reusable library serves them better than content trapped in a single
board. (Note: each mode still owns its own content *type* — Roulette will have its
own card library; the trivia library isn't forced to fit it.)

## API surface (all host-gated except /auth/login)

| Method | Path | Purpose |
|---|---|---|
| POST | `/api/auth/login` | password → token |
| GET | `/api/auth/check` | validate token |
| GET/POST | `/api/categories` | list / create category |
| PUT/DELETE | `/api/categories/:id` | rename / delete |
| GET/POST | `/api/questions` | list (`?categoryId=`) / create |
| PUT/DELETE | `/api/questions/:id` | update / delete |
| GET/POST | `/api/boards` | list summaries / create |
| GET | `/api/boards/:id` | full board (slots + questions) |
| PUT/DELETE | `/api/boards/:id` | rename / delete |
| POST | `/api/boards/:id/slots` | place a question |
| PUT/DELETE | `/api/slots/:id` | move/revalue / remove |

## Auth

Single host. `POST /api/auth/login` checks the submitted password against
`HOST_PASSWORD` (constant-time compare) and returns an HMAC-signed token
(`<expiry>.<signature>`, signed with `SESSION_SECRET`, 12h TTL). Clients send it as
`Authorization: Bearer <token>`. No user table, no JWT library — the mechanism is
intentionally small and visible.

## Frontend (host)

Plain CSS, no framework (learning project). React + Vite. Structure:
- `api.ts` — fetch wrapper; stores token in localStorage, attaches Bearer header.
- `components/Login.tsx` — password screen.
- `components/Library.tsx` — categories + questions CRUD.
- `components/Boards.tsx` + `BoardEditor.tsx` — create boards, place library
  questions into a visual grid (columns × value rows).

## Security note

The `answer` field is only returned by host-authenticated routes. Players (added in
later phases) never call these endpoints and never receive answers.
