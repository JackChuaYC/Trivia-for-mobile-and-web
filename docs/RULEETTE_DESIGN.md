# RuLEEtte — Design Doc

Design for the second game mode, **RuLEEtte** (user-facing name; internal `GameMode`
id = `roulette`). A homage to Dropout's Game Changer "Rulette". This doc is the plan
reviewed BEFORE implementation — pairs with `.kiro/steering/project.md`.

> Status: design (no code yet). Gameplay confirmed with the user; built behind the
> existing `GameMode` Strategy abstraction, reusing the session/lobby/connection layer.

---

## 1. Concept

A spinning "onion" wheel. The host moderates and dishes out points; players spin on
their phones; a big-screen board shows the wheel + everyone's collected cards. Players
accumulate **rules** (and modifier cards) they must obey; the host adjudicates breaks,
awards/deducts points, and can pass rules around. The game ends when a spin lands on the
**game-end** position (only possible once the host arms it).

Three UIs, same roles as Jackpardy:
- **Host `/host`** — moderator + content author.
- **Player `/`** — spins; sees their own wheel slice + their cards.
- **Board `/board`** — the wheel + all players' cards (big screen).

---

## 2. The onion wheel

The wheel has **N positions** (segments). Each authored position is an onion with two
layers; there is also exactly one **game-end** position.

```
Position (authored):
  outer  → a RULE            (pastel blue)   — revealed on the 1st landing
  inner  → ONE of:
             a PROMPT         (pastel pink)   — a one-off task, host-judged
             a simple MODIFIER(pastel yellow) — a card that attaches (flavor only)
             a game-changing MODIFIER (yellow)— hard-coded effect (LATER; see §7)
                                                only appears if enabled for the game

Game-end position: ends the game. Unreachable until the host arms it.
```

**Position lifecycle (shared/global state — the position remembers across players):**
1. **Fresh** → first player to land takes the **Rule** (attaches to that player). The
   inner layer is now exposed.
2. **Rule taken** → the **next** player (ANY player) to land on that same position
   triggers the **inner**:
   - **Prompt** → host-judged one-off (host awards/deducts). Position becomes **spent**.
   - **Simple modifier** → attaches as a card to the landing player. Position **spent**.
   - **Game-changing modifier** → (later) executes its effect. Position **spent**.
3. **Spent** → further landings do nothing (host re-spins / it's a dud).

Colors are the category language throughout (wheel segments + oblong cards):
**Rule = pastel blue, Prompt = pastel pink, Modifier = pastel yellow.**

---

## 3. The spin (server-authoritative)

The spin RESULT is decided by the **server**; all clients animate **to that same
landing position**, so the player's phone slice and the big board agree, and the shared
position-state stays consistent.

- Host unlocks the wheel for exactly one player (or locks all — §5).
- The unlocked player taps **Spin** on their phone.
- Server picks the landing position from the current probability set:
  - **Game-end NOT armed:** draw uniformly from **content positions only** (game-end
    probability = 0).
  - **Game-end armed:** draw uniformly from **all positions incl. game-end**
    (each = 1/N).
- Server computes the final wheel angle for that position, broadcasts
  `roulette:spinResult { positionId, angle, nonce }`.
- Every client animates the wheel to `angle` (same easing/duration), lands on the
  position, then the server-resolved outcome (rule attach / inner trigger / game-end) is
  already reflected in the next state snapshot.

Clients NEVER decide the outcome or the landing — they render what the server sends.

---

## 4. Cards, rules, transfer, the host-as-player

- **Attached cards** = Rules (blue) + simple Modifiers (yellow) accumulate on a player,
  shown in **oblong containers** on their phone and under their name on the board.
- **Prompts do NOT attach** — they're one-off tasks, judged then gone.
- **Host is a player too:** has an avatar (placeholder) + a card collection, **starts
  with the "host" rule**, can receive/hold rules — but also moderates.
- **Rule transfer:** the **host** can move a rule from one player to another (host-only,
  any time). (Game Changer's "catch + transfer" is realized as host-driven transfer.)
- **Call-outs** are verbal in the room; the host adjusts points/transfers accordingly
  (no dedicated phone call-out button in v1).

---

## 5. Turn control & scoring

- **Turn gating:** host **unlocks the wheel for one player at a time**; only that
  player's Spin is active. Host also has **"lock all"** (wheels off for everyone).
- **Game-end arm:** a host toggle. Off → game-end unreachable (0%). On → reachable at
  1/N. Game-end is always visually present on the wheel.
- **Scoring:** fully **host-controlled** — host awards/deducts points manually (reuses
  the existing host score controls). **Solo players** for v1 (no teams).
- **Game end:** landing on game-end → the final **scoreboard** (reuses the shared
  `Scoreboard`/ranking from Jackpardy). Ending the game ≠ ending the session.

---

## 6. Content authoring (RuLEEtte library)

Mirrors the Jackpardy question bank (host-authored, CRUD, Prisma/SQLite). The host
authors **per-position pairs**:

```
RoulettePosition (persisted):
  id
  rule        : text            (the outer rule)
  innerType   : "prompt" | "modifier"
  innerText   : text            (the prompt task, or the simple-modifier text)
  order       : int             (position order on the wheel)
```

- Wheel size N = (number of authored positions) + 1 game-end position.
- A separate **built-in game-changing modifier catalog** (hard-coded) with per-game
  **enable toggles** (host picks which are active). Their effects are implemented LATER
  (§7); for now the catalog + toggles are scaffolded.
- Like the question bank, this is durable (DB); live game state (which positions are
  revealed/spent, who holds what) is **in server memory** during a session.

---

## 7. Game-changing modifiers (scaffolded now, effects LATER)

Some modifiers change the whole game and therefore need **hard-coded** behavior, not
free text — e.g. "australia" (reverse every rule), "left" (all players pass their rules
one seat left). These:
- Live in a **built-in catalog** (code), each with an id + display text + an effect fn.
- Are **enabled/disabled per game by the host**.
- Sit **under a rule** in the onion, exactly like simple modifiers (revealed on the 2nd
  landing), but execute their effect instead of just attaching.

**v1 scope:** build the catalog + host enable/disable toggles + the engine extension
point (a `applyGameChangingModifier(id)` hook), with **few or zero real effects wired**.
Flesh out actual effects once the user provides the full list. This boundary is explicit
so the core wheel ships without waiting on the effect catalog.

---

## 8. The three UIs

### Board `/board` (big screen)
- **Top/centre:** the wheel — only ~**1/6th visible** behind a fixed **pointer arrow**;
  the rest spins off-screen. Spin animation plays here.
- **Bottom:** a strip of **every player (incl. host)** — name, placeholder avatar, and
  their **oblong cards** (blue rules / yellow modifiers).
- Public only: shows revealed rules/cards and spin outcomes; no host controls. Game-end
  → the scoreboard.

### Player `/` (phone)
- Their own **1/6th spinning slice** (mirrors the board's visible wedge) + a **Spin**
  button (enabled only when the host has unlocked them).
- Their **oblong cards** collection (rules + modifiers).
- Pre-start: the existing lobby/join flow is reused.

### Host `/host` (control panel)
- **Content authoring:** the RuLEEtte library (position pairs) + game-changing modifier
  enable toggles.
- **Run controls:** unlock-wheel-per-player, lock-all, **arm game-end** toggle,
  award/deduct points, **transfer a rule** between players, **judge a prompt**.
- Sees everything (all cards, position states).

---

## 9. Architecture & reuse

- RuLEEtte is a **new `RouletteMode implements GameMode`** on the server. The session
  engine (players, scores, host, connection, lobby, the snapshot broadcast) is reused
  unchanged — RuLEEtte owns its content type + gameplay, Jackpardy's buzzer/board code is
  untouched.
- New **shared types** (RouletteView: positions, reveal state, each player's cards,
  wheel angle) + **events** (roulette:spin, spinResult, host unlock/lock/arm/transfer/
  judge, content CRUD).
- **Theme:** Game Changer **homage** via per-mode `data-theme="roulette"` token overrides
  — pastel blue/pink/yellow on a high-contrast dark stage; Jackpardy's look unchanged.
  Plain CSS, system-fonts-first. Homage, not a brand copy.

---

## 10. Build order (proposed, split into reviewable PRs)

1. **RuLEEtte library** — Prisma model + CRUD + host authoring UI (positions, colors,
   game-changing toggles scaffold). No live play yet.
2. **RouletteMode + spin core** — the mode class, onion position state, server-authoritative
   spin, rule-attach + inner-trigger, turn gating, game-end arm. Minimal UI to drive it.
3. **The wheel UI + theme** — the animated 1/6th wheel on board + phone, oblong cards,
   player strip, the pastel Game-Changer-homage `data-theme`.
4. **Host run controls** — transfer rule, judge prompt, points, lock-all.
5. **(Later) game-changing modifier effects** — once the user supplies the list.

---

## Open items (not blocking the design, decide as we build)
- Exact wheel size guidance (min/max positions for a good spin feel).
- Whether a "spent" position shows visually as used on the board.
- Avatar handling beyond the placeholder.
