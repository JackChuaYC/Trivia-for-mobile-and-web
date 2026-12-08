# Jackpardy — Project Steering

Locked decisions and conventions for this project. Keep this in sync as decisions change.

## What we're building
A real-time trivia-night web app for playing with friends. A single **host** manages a
question bank and runs a live session; **players** join from their phones (buzzers +
scoreboards). First game mode is **Jackpardy** (Jeopardy-style). More modes (e.g. Roulette)
are added later behind a shared `GameMode` abstraction (Strategy pattern).

## Tech stack (locked)
- **Language:** TypeScript everywhere (client, server, shared).
- **Monorepo:** npm workspaces — `shared/`, `server/`, `client/`.
- **Backend:** Node + Express (REST) + Socket.IO (live session).
- **Frontend:** React + Vite (responsive web, no native app).
- **Database:** SQLite via Prisma (swappable to Postgres by changing the datasource only).
- **Live game state:** in-memory on the server (single authoritative instance). Redis only
  if we ever need multiple instances; not now.
- **Validation:** zod (v4) on the server.

## Architectural principles
- **Server is authoritative.** Clients render state; the server decides buzz order, scores,
  and turn flow. Never trust client timing for buzzing.
- **Durable vs. ephemeral.** The question bank lives in SQLite. Live game state (players,
  buzzes, scores during a game) lives in server memory, not the DB.
- **Shared types.** Every cross-boundary shape (domain types + Socket.IO events) is defined
  once in `shared/` and imported by both sides.
- **Deployment-agnostic.** All environment-specific values come from env vars, so the same
  code runs on a LAN now or on the internet later.
- **OOP for game modes.** The session engine depends only on a `GameMode` interface; each
  mode (Jackpardy, later Roulette) is a concrete implementation.

## Locked rules
- **Host:** single host, authenticated by a password set via env var (`HOST_PASSWORD`),
  exchanged for a session token. No registration, no user table.
- **Host judges correctness** of verbal answers. Only the host ever sees correct answers.
- **Players:** no accounts. A secret browser session token = a rejoinable seat with retained
  score (prevents hijacking). Players create/join their own team or play solo.
- **Scoring:** points are attributed to the **individual** who answered. A team's score is the
  **sum of its members'** scores. Solo player = a team of one. Buzzing player answers;
  steal-on-wrong opens the buzzer to everyone (including teammates).
- **Host overrides:** host can set any player's score, award bonus points, reassign/kick.

## Content model (Option A — locked)
- Content is a **flat, reusable library per content type**, decoupled from how a game uses it.
- Trivia library: `Category` (a reusable tag) has many `Question`s.
- A `JackpardyBoard` is an **arrangement**: it has `BoardSlot`s, each placing a library
  question at a (column, row) with a per-board `value` and Daily-Double flag.
- Slots **reference** questions by id (reuse) — they do NOT copy. Editing a question updates
  it everywhere it's used. Deleting a question is blocked (DB `Restrict`) while it's on a board.
- A question's `defaultValue` is a suggestion; the real on-board value lives on the slot, so the
  same question can be worth different amounts on different boards.
- Each future mode owns its OWN content type (e.g. a `RouletteCard` library); the trivia
  library is not forced to serve shapes it doesn't fit.

## Game mode 2: Roulette (future — researched, NOT yet built)
Based on Dropout's Game Changer "Rulette"/"Rulette 2". Mechanics (for later design):
- Players spin a wheel; each spin yields a **rule**, a **prompt**, or a **modifier** card.
- Rules attach to the spinning player and accumulate; they must obey all held rules.
- Prompts are things players act out while obeying their current rules.
- Modifiers alter existing rules.
- If a player catches another breaking one of their rules, they tattle to the host, gain a
  point, and transfer one of their rules onto the breaker. If the host catches it first, the
  breaker just loses a point (no transfer).
- Confirms the `GameMode` boundary is drawn high: the session engine owns players/scores/host;
  each mode owns its content + gameplay. Buzzers are Jackpardy-specific; wheel/rules are Roulette-specific.

## Session & lobby rules (Phase 3 — locked)
- **Room codes:** 4-letter uppercase (e.g. "WXYZ"). Easy to read aloud / type on a phone.
- **Join:** same web app, role-based screens. Host displays a QR code encoding the LAN-IP
  join URL + room code; players scan or type the code.
- **Teams before start:** players self-serve — create/join/switch teams freely; unlimited size.
- **Start does NOT hard-freeze the room.** It freezes *player self-service* team switching, but:
  - **Late joiners ARE allowed** at any time (even mid-game). A late joiner enters with no team
    and 0 score; the **host** then assigns their team and adjusts points as needed.
  - The **host** can always move any player between teams and set/adjust scores (full override),
    before and after start.
- **Reconnect identity:** on first join the server issues a secret token stored in the phone's
  localStorage; reconnecting presents it to reclaim the exact seat + score (anti-hijack). The
  host may still reassign/kick.

## Jackpardy (mode 1) rules
- Board of categories × point values.
- Question types: text, image, audio, video. Answers are verbal (host-judged) except Final.
- Daily Double: player may wager.
- Steal-on-wrong: a wrong answer opens the buzzer to others.
- Final Jackpardy: typed answers + wagers.

## Implementation phases
1. ✅ Scaffold (monorepo, shared types, Express+Socket.IO+Prisma, React smoke test).
2. **Question bank** — REST API + Prisma data access + host login + host CRUD UI. (current)
3. Session plumbing — room codes, player join, lobby, teams.
4. Buzzer core — authoritative ordering, scoring, host overrides, rejoin.
5. Jackpardy game flow — board, Daily Double, steal, Final Jackpardy.
6. Polish — reconnection, scoreboards, mobile.
7. Later — Roulette mode + internet deployment.

## Conventions
- Prefer plain CSS over a styling framework for now (learning project; keep fundamentals visible).
- When changing dependencies, run `npm install` and commit the updated `package-lock.json` in
  the same change. Resolve audit issues with targeted `overrides`, not `npm audit fix --force`.
- Branch policy: work on feature branches, PR into `main`.
