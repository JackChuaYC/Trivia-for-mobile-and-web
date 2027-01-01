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

## Three displays (locked)
The app serves three distinct roles/screens off the same web app:
1. **Host display** (`/host`): private control panel — question bank, run session, judge
   answers (sees correct answers + full buzz order), host overrides. Buzz controls are
   host-only.
2. **Contestant display** (`/`): each player's phone — buzzer button + their own score/team.
   Never shows answers or the full buzz order.
3. **Gameboard display** (`/board?code=XXXX`): read-only big-screen/projector presentation —
   board grid, active clue (NO answer), scores/leaderboard, buzz results. Public info only;
   no controls, no answers. Scaffolded in Phase 4, fleshed out in Phase 5 with the board.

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

## Game mode 2: RuLEEtte (Phase 7 — decisions locked, rules TBD)

Second game mode, inspired by Dropout's Game Changer "Rulette"/"Rulette 2".

**Naming (locked):**
- **User-facing name: "RuLEEtte"** (exact capitalization — capital R, L, E, E).
- **Internal `GameMode` id stays `roulette`** (lowercase, code-safe). Keep display name and
  code id separate; never rename the id to the stylized form.

**Theme (locked):**
- RuLEEtte screens get a **Game Changer HOMAGE** look (bold, high-energy game-show vibe:
  spinning wheel, playful typography, high-contrast neon-on-dark). It is an homage in the
  same spirit — NOT a copy of Dropout's brand assets, logos, or trademarked fonts.
- **Per-mode theming via `data-theme`** (locked approach): a `data-theme="roulette"` attribute
  (or class) on a wrapper swaps CSS custom-property token overrides. Jackpardy screens keep
  the current "Modern Studio Broadcast" look unchanged; RuLEEtte screens adopt the homage theme.
  No duplicated stylesheets — tokens are overridden under the `[data-theme]` selector.

**Build approach (locked):**
- Build the RuLEEtte **game mode first**, applying the Game Changer homage theme to its
  screens as we build them (don't theme a blank page). Capture the theme as a reusable style
  skill AFTERWARD only if the user wants it locked as a standard.
- Plain CSS still (no framework), per the existing styling rule. Homage, system-fonts-first
  (web fonts only with solid fallbacks, for offline LAN parity).

**Reuse of the `GameMode` abstraction (why this is cheap):** the session engine owns
players/teams/scores/host/connection; RuLEEtte is a NEW class implementing `GameMode` with
its OWN content type (e.g. a wheel-card library) and gameplay. Jackpardy's buzzer/board code
is untouched. The `GameMode` boundary was drawn high in Phase 5 precisely for this.

**Rules: TBD** — the user will specify RuLEEtte's gameplay (wheel cards, rules/prompts/
modifiers, scoring, call-outs, teams/solo) before implementation. The earlier research below
is reference only, to be superseded by the user's actual rules.

### Research reference (Game Changer mechanics — to be confirmed/superseded by the user)
- Players spin a wheel; each spin yields a **rule**, a **prompt**, or a **modifier** card.
- Rules attach to the spinning player and accumulate; they must obey all held rules.
- Prompts are things players act out while obeying their current rules.
- Modifiers alter existing rules.
- If a player catches another breaking one of their rules, they tattle to the host, gain a
  point, and transfer one of their rules onto the breaker. If the host catches it first, the
  breaker just loses a point (no transfer).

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

## Buzzer & scoring (Phase 4 mechanics + Phase 5 note)
- Server-authoritative buzzing: host arms the buzzer; server stamps arrival order and picks a
  single winner. No client timing trusted. First-to-arrive wins; no tie-breaker UI needed.
- Lockout: once someone wins, others are locked until the host resets/re-opens.
- Buzz controls are **host-only**; players only see their own buzzer button + result.
- Phone buzz feedback: button turns red + `navigator.vibrate` where supported (iOS ignores
  harmlessly) + clear "you buzzed first" / "locked" states.
- Phase 4 wrong-answer handling is **host-driven**: host re-opens buzzing; the player who
  missed is locked out of the re-open. Phase 5 makes steal-on-wrong automatic (opens to all,
  including teammates), per the Jackpardy rules.
- **Scoring judging UI (full impl, Phase 5):** when a clue has a value, the host gets three
  options — "Correct (+value)", "Wrong (-value)", and "Correct/Wrong with a custom amount".
  Phase 4 keeps it to buzzer mechanics + the existing manual +/-/set score controls.

## Jackpardy game flow (Phase 5 — locked)
Built behind a `GameMode` interface attached to `GameSession` (Strategy pattern); the session
engine stays generic (players/teams/buzzer/scores) while `JackpardyMode` owns game flow.
- **Host-driven, face-to-face:** the host does ALL clicking based on what contestants say
  aloud. Players only buzz (and, in Final, type a wager + answer). Host picks every clue;
  "whose turn" is a light indicator only (no enforced turn navigation for players).
- **Clue reveal:** host selects a clue from the board → revealed big on `/board` (and the
  answer shown only to the host) → host arms the buzzer (Phase 4 mechanics).
- **Judging (value-aware):** host gets Correct (+value), Wrong (-value), or custom amount.
- **Steal-on-wrong (automatic in Phase 5):** a wrong answer auto-re-opens the buzzer to
  everyone else (including teammates); the player who missed is locked out.
- **Daily Double:** host enters the wager (player says it aloud); any amount allowed (no cap);
  correct/wrong applies ±wager; no buzzer (only that player answers).
- **Final Jackpardy:** category shown → everyone wagers on their phone → clue revealed →
  everyone types an answer on their phone → host reveals each player's wager+answer and marks
  correct/wrong, applying ±wager.
- **Rounds (PR 5c):** a session plays up to **2 boards (rounds)**, chosen **up front** at game
  start. Scores carry across rounds. **Round 2 values are auto-doubled** (100–500 → 200–1000).
  When round 1's clues are all used, the host advances to round 2; after round 2, Final Jackpardy.
- **Final Jackpardy (PR 5c):** category shown → every (connected) player wagers on their phone
  (0..their current score; negative-score players can't wager / are excluded) → clue revealed →
  each player types an answer on their phone → host reveals each player's wager+answer and marks
  correct/wrong, applying ±wager.
- **Build order:** PR 5a = GameMode abstraction + board load + clue reveal + value-aware
  Correct/Wrong/custom scoring. PR 5b = Daily Double + automatic steal. PR 5c = 2 rounds
  (pick up front, round-2 values doubled) + Final Jackpardy.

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
