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

## Live sessions (Phase 3)

Real-time session layer over Socket.IO. The server is authoritative; clients render
snapshots and send intents.

```
Host browser ─┐                              ┌─ GameSession (in-memory, authoritative)
Player phone ─┼─ Socket.IO room (= roomCode) ┤   players, teams, scores, started
Player phone ─┘                              └─ snapshot() broadcast on every change
```

- **GameSession** (`server/src/session/GameSession.ts`): the authoritative state for one
  live game. Holds players (each with a secret reconnect token + current socket), teams,
  scores, and the `started` flag. `snapshot()` strips secrets before broadcast. Mode-agnostic
  so a `GameMode` attaches in Phase 5.
- **SessionStore** (`SessionStore.ts`): in-memory registry keyed by room code; generates
  unique 4-letter codes (alphabet excludes I/O to avoid 1/0 confusion).
- **handlers** (`handlers.ts`): maps Socket.IO events to state mutations, then broadcasts to
  the room. Host events require the host token; player events are scoped by the socket's seat.
- **Rooms:** the Socket.IO room name is the room code, so `io.to(roomCode).emit()` reaches
  exactly that session.

### Lobby rules
- Room codes: 4-letter uppercase. Host shows a QR encoding `<origin>/?join=CODE` (uses the
  host's own origin, so a LAN phone reaches the right machine — not `localhost`).
- Before start: players self-serve teams (create/join/switch/solo), unlimited size.
- Start locks *player* team self-service only. **Late joiners allowed any time**; they enter
  with no team + 0 score and the host assigns team/score. Host override (assign team, set/adjust
  score, kick) works before and after start.
- Reconnect: first join issues a secret token stored in the phone's localStorage; reconnect
  presents it to reclaim the exact seat + score. Disconnect keeps the seat (marked offline).

### Dev CORS
`server/src/config.ts` `corsOrigin`: in development, allows any localhost/127.0.0.1/private-LAN
origin (so phones on the same wifi work without editing CLIENT_ORIGIN); in production, strict
allow-list only.

## Buzzer (Phase 4)

Server-authoritative buzzing. The host arms the buzzer; players tap; the **server** stamps
arrival order and declares one winner. No client timing is trusted.

- **Buzzer phases:** `idle` → `armed` (buzzers live) → `locked` (winner set).
- `GameSession.buzz(playerId)` appends to a server-side order; the first eligible buzz wins
  and flips to `locked`. Ineligible buzzes (not armed, locked out, duplicate) are rejected.
- **Wrong answer (Phase 4, host-driven):** `host:reopenBuzzer` locks out the current winner
  and re-arms for everyone else. The lockout set persists across re-opens, so repeated wrong
  answers progressively exclude those who missed. (Phase 5 automates steal-on-wrong.)
- **Role-aware snapshot:** the full buzz `order` is host-only. Players and the board see only
  the winner. The host receives its own snapshot (with order) emitted to its socket id.
- **Phone feedback:** the player buzzer button is a big circular control; it vibrates
  (`navigator.vibrate`, where supported) on tap and win; iOS ignores vibration harmlessly.

### Three displays
- **`/host`** — control panel. Buzzer controls (arm/reset/reopen) are here and host-only;
  shows winner + full order.
- **`/`** — player: buzzer button + own score. No order, no answers.
- **`/board?code=XXXX`** — read-only big screen. Joins via `board:join` as a passive observer
  and renders public state (scores, team totals, buzz banner). No controls, no answers. The
  board grid + active clue are added in Phase 5.

## Jackpardy game flow (Phase 5)

Built behind a `GameMode` interface (Strategy). `GameSession` stays generic (players,
teams, buzzer, scores) and holds an optional `mode`; `JackpardyMode` owns the game flow and
contributes a role-aware `view()` to the snapshot.

```
GameSession ── mode: GameMode ──▶ JackpardyMode (board cells, active clue, phase)
   snapshot.game = mode.view({ isHost })   // host view includes the clue answer; others don't
```

### PR 5a (board + clue + scoring)
- `host:loadBoard` → server loads a JackpardyBoard (Prisma) into a new `JackpardyMode`.
- `host:selectClue` → reveals a clue (phase "clue"); `host:closeClue` → back to board.
- `host:judge { playerId, correct, amount? }` → `JackpardyMode.judgeActive` returns the signed
  delta (+value / -value, or `amount` if given); the session applies it, marks the clue used,
  resets the buzzer. Host does all clicking; players only buzz.
- The clue `answer` is included only in the host's snapshot view, never players/board.

### Three displays in play
- `/host`: board picker → clickable grid → clue view with answer + arm buzzer + Correct/Wrong/custom.
- `/`: player sees the clue text + buzzer.
- `/board`: public grid (used cells darken) and the revealed clue with media — never the answer.

### PR 5b (Daily Double + automatic steal)
- **Automatic steal-on-wrong:** `JackpardyMode.judgeActive` returns `resolved`. A wrong answer
  on a NORMAL clue applies −value but is NOT resolved; the session calls `stealReopen(playerId)`
  — locks out that player, re-arms the buzzer for everyone else, clue stays open. Correct (or a
  Daily Double) resolves and resets the buzzer.
- **Daily Double:** no buzzing. The host picks the player + enters a wager (`host:setDailyDouble`,
  any amount). The clue prompt/media are hidden from players + board until the wager is set
  (the board shows "DAILY DOUBLE"). Then the host judges Correct/Wrong applying ±wager to that
  player; always resolves.

### PR 5c (rounds + Final Jackpardy)
- **Rounds:** `host:startRounds { boardIds[1..2], finalQuestionId? }` builds a `JackpardyMode`
  with up to 2 rounds. **Round 2 values are auto-doubled** (`value * 2^(roundIndex)`). When a
  round's clues are all used → phase `"roundComplete"`; `host:nextRound` advances. Scores carry.
- **Final Jackpardy:** `host:startFinal` seeds entries for connected players with a positive
  score. Sub-phases via `host:finalAdvance`: `wager` → `clue` → `reveal`.
  - Players submit `player:finalWager` (server clamps to 0..their score) and `player:finalAnswer`.
  - Wagers/answers are hidden room-wide until `reveal`; the clue answer stays host-only.
  - `host:finalJudge { playerId, correct }` applies ±that player's wager.
- Board display shows a round indicator, round-complete interstitial, and the Final
  (category → clue → reveal with everyone's answers).

## Media uploads

Questions can use media via a pasted URL or an uploaded local file.
- `POST /api/upload` (host-only, multer): accepts image/audio/video, 25 MB cap, stores on
  the server's disk (`config.uploadDir`, default `uploads/`) with a random filename; returns
  `{ url: "/uploads/<file>", type }`. The path is saved as the question's `mediaUrl`.
- Uploaded files are served publicly at `/uploads` (players + board load them).
- Client `mediaSrc(mediaUrl)` resolves display src: absolute URLs as-is; relative `/uploads/..`
  paths are prefixed with the server origin (since media is served by the server, not the client).
- Local-disk storage suits the LAN/offline use case; no external storage service.

## Security note

The `answer` field is only returned by host-authenticated routes. Players (added in
later phases) never call these endpoints and never receive answers.
