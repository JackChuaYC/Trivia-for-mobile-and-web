/**
 * Core domain types shared between client and server.
 * Defined once here so a change to a shape is caught on both sides at compile time.
 */

/** Which game mode a session is running. New modes are added here + a GameMode impl on the server. */
export type GameModeId = "jackpardy" | "roulette";

/**
 * RuLEEtte: a wheel position's inner-layer kind (revealed on the 2nd landing).
 *  - "prompt":      a one-off task (host judges).
 *  - "modifier":    a simple text modifier that attaches as a card.
 *  - "gamechanger": a built-in game-changing modifier (flip/clone/australia/…). Does NOT
 *                   attach a card — the host moderates and applies it via the controls.
 */
export type RouletteInnerType = "prompt" | "modifier" | "gamechanger";

/** RuLEEtte: a host-authored wheel position (the "onion": outer rule + inner prompt/modifier). */
export interface RoulettePosition {
  id: string;
  rule: string;
  /** Optional inverted text for the rule (used by FLIP / AUSTRALIA). */
  flipText?: string | null;
  innerType: RouletteInnerType;
  /** For "prompt"/"modifier": the task/modifier text. For "gamechanger": a label/notes. */
  innerText: string;
  /** For "gamechanger": which built-in modifier the host should apply. */
  modifierId?: GameChangingModifierId | null;
  order: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Live RuLEEtte game state (ephemeral, in the running session — not the DB).
 */

/** A wheel position's lifecycle state (shared/global — the position remembers). */
export type RoulettePositionState = "fresh" | "ruleTaken" | "spent";

/** One live wheel slot. The special game-end slot has isGameEnd = true. */
export interface RouletteSlot {
  /** index on the wheel (0-based), also the visual segment order. */
  index: number;
  /** null for the game-end slot. */
  positionId: string | null;
  isGameEnd: boolean;
  state: RoulettePositionState;
  /** Label to show on the wheel segment (short). */
  label: string;
  /** Segment category for coloring: "rule" once fresh, then its inner kind; "end". */
  kind: "rule" | "prompt" | "modifier" | "gamechanger" | "end";
  /** Outer rule text — shown once revealed (state !== "fresh") or always to host. */
  rule?: string;
  /** Inner text — shown once the rule is taken (or to host). */
  innerText?: string;
  innerType?: RouletteInnerType;
}

/** A card attached to a player (a rule or a modifier they've accumulated). */
export interface RouletteCard {
  id: string;
  /** Displayed text. When `isFlipped` and a flip text exists, this already holds it. */
  text: string;
  kind: "rule" | "modifier";
  /** The rule's inverted text, if the author supplied one (for FLIP / AUSTRALIA). */
  flipText?: string;
  /** The un-flipped (original) text, retained so a FLIP can toggle back. */
  baseText?: string;
  /** True when the rule is currently inverted (by FLIP or AUSTRALIA). */
  isFlipped?: boolean;
  /** Marks the "host" rule (e.g. "Host the show") — carrying it can imply host duties. */
  isHostRule?: boolean;
  /** Marks a physical prop rule (handcuffs, hat, …) — informational only. */
  isPhysical?: boolean;
}

/**
 * RuLEEtte "game-changing" modifiers — hard-coded mechanics the host triggers, which
 * the engine executes (design doc §7). Distinct from simple text modifiers that just
 * attach as a card.
 *  - left:         each player passes one selected card to the player on their left.
 *  - clone:        duplicate a card onto a target player.
 *  - flip:         invert one rule's text (isFlipped toggles).
 *  - swap:         exchange one card between two holders (players / host / golden rule).
 *  - australia:    flip EVERY in-play rule + set a persistent "Australia" accent flag.
 *  - freakyFriday: two players swap their ENTIRE rule sets.
 */
export type GameChangingModifierId =
  | "left"
  | "clone"
  | "flip"
  | "swap"
  | "australia"
  | "freakyFriday";

/** Catalog entry describing a game-changing modifier for the host UI. */
export interface GameChangingModifier {
  id: GameChangingModifierId;
  label: string;
  description: string;
  /** How many target holders the host must pick before applying (0, 1, or 2). */
  targets: 0 | 1 | 2;
}

/**
 * A player-submitted accusation awaiting host adjudication: accuser says accused broke
 * a specific rule. The host then resolves it valid/false.
 */
export interface RouletteAccusation {
  id: string;
  accuserId: string;
  accuserName: string;
  accusedId: string;
  accusedName: string;
  /** The cited rule's id on the accused (or "golden" for the Golden Rule). */
  ruleId: string;
  /** The cited rule's text (snapshotted for display + the log). */
  ruleText: string;
}

/**
 * A host-assigned "delegated mechanic" task: the host picks the mechanic + participants,
 * and the assigned PLAYER chooses the actual rule(s) on their phone, then it fires.
 *  - flip:  the assigned player picks one of THEIR OWN rules to flip.
 *  - give:  the assigned player (giver) picks one of their rules to give to `other`.
 *  - clone: the assigned player (source) picks one of their rules to clone onto `other`.
 *  - swap:  the assigned player (swapper) picks one of their rules AND one of `other`'s.
 *  - shred: the assigned player picks one of THEIR OWN rules to destroy.
 */
export interface RouletteDelegatedTask {
  id: string;
  kind: "swap" | "give" | "clone" | "flip" | "shred";
  /** The player who chooses on their phone. */
  assignedPlayerId: string;
  assignedPlayerName: string;
  /** The counterparty holder (a player or the host seat). Absent for flip. */
  otherId?: string;
  otherName?: string;
  /** Snapshot of the assigned player's cards (for their picker). */
  myCards: RouletteCard[];
  /** Snapshot of the other holder's cards (swap only — the player picks one of these). */
  otherCards?: RouletteCard[];
}

/** A logged event in the RuLEEtte history (spins, modifiers, accusations). */
export interface RouletteEvent {
  id: string;
  /** ISO timestamp. */
  at: string;
  /** Short human-readable description, e.g. "Ana accused Ben (valid): Speak in rhyme". */
  text: string;
  /** Coarse kind for optional styling/filtering. */
  kind: "spin" | "modifier" | "accusation" | "golden" | "transfer";
}

/** The session-wide Golden Rule (board rule), applied to everyone on top of their own. */
export interface GoldenRuleView {
  /** Current display text (already reflects a flip), or null if no golden rule set. */
  text: string | null;
  /** The inverted text if supplied. */
  flipText?: string;
  isFlipped: boolean;
}

/**
 * A "holder" of cards for give/swap/clone targeting: a player, the host seat, or the
 * special Golden Rule slot. Modeled in the view so the host UI can list all targets.
 */
export type RouletteHolderKind = "player" | "host" | "golden";

/** Serializable holder reference sent over the wire (player needs an id; others don't). */
export type RouletteHolder =
  | { kind: "player"; id: string }
  | { kind: "host" }
  | { kind: "golden" };

/** A player as shown on the RuLEEtte stage (cards + turn/lock state + score). */
export interface RoulettePlayerView {
  id: string;
  name: string;
  /** true if it's this player's turn to spin (host unlocked them). */
  canSpin: boolean;
  /** Running score (host-adjudicated ±1s), shown on the board + phone. */
  score: number;
  cards: RouletteCard[];
}

/** The outcome of the most recent spin, for the center result plaque. */
export interface RouletteResult {
  slotIndex: number;
  kind: "rule" | "prompt" | "modifier" | "gamechanger" | "end";
  /** Headline text to show (the rule taken, the inner triggered, or "GAME END"). */
  text: string;
  /** the player the result applied to (who spun), if any. */
  playerId: string | null;
}

/** Live RuLEEtte view carried in the session snapshot when a RuLEEtte game is active. */
export interface RouletteView {
  mode: "roulette";
  /**
   * Phase:
   *  - "ready":   waiting for the host to unlock a player / a spin
   *  - "spinning":a spin is in flight (clients animate to targetRotation)
   *  - "revealed":the spin landed; result shown
   *  - "gameover":game-end landed
   */
  phase: "ready" | "spinning" | "revealed" | "gameover";
  slots: RouletteSlot[];
  players: RoulettePlayerView[];
  /** The player currently permitted to spin (host-unlocked), or null if locked. */
  activePlayerId: string | null;
  /** Authoritative target rotation (deg) for the current/last spin; clients animate to it. */
  targetRotation: number;
  /** Increments each spin so clients can detect a fresh spin to animate. */
  spinNonce: number;
  /** The landed result (present from "revealed"/"gameover"). */
  result: RouletteResult | null;
  /** Whether the game-end slot is reachable (host armed it). Host-only detail. */
  gameEndArmed?: boolean;
  /** The session-wide Golden Rule (board rule) applied to everyone. */
  goldenRule: GoldenRuleView;
  /** True once AUSTRALIA has been triggered (persistent accent + mass-flip state). */
  australiaActive: boolean;
  /** The host's own card collection (the host is a card-holder too; still doesn't spin). */
  hostCards: RouletteCard[];
  /** The host's display name (they name themselves; defaults to "Host"). */
  hostName: string;
  /** Recent game events (most recent last), for the host's activity log. Host-only. */
  events: RouletteEvent[];
  /** Player-submitted accusations awaiting host adjudication. Host-only. */
  pendingAccusations: RouletteAccusation[];
  /** A host-assigned delegated mechanic awaiting the assigned player's choice, or null.
   *  Visible to all (card texts aren't secret); the assigned player's phone acts on it. */
  delegatedTask: RouletteDelegatedTask | null;
}

/** Media/content type of a question. Verbal answers are judged by the host for all of these. */
export type QuestionType = "text" | "image" | "audio" | "video";

/** Role of a connected socket within a session. */
export type Role = "host" | "player";

/**
 * Content model (Option A): a flat, reusable Question library tagged by Category.
 * A JackpardyBoard is an arrangement of BoardSlots that REFERENCE library questions.
 */

/** A reusable clue in the flat library. */
export interface Question {
  id: string;
  categoryId: string;
  type: QuestionType;
  /** The clue shown to players. */
  prompt: string;
  /** URL to image/audio/video when type !== "text". */
  mediaUrl?: string;
  /** The correct answer. Only ever sent to the host client, never to players. */
  answer: string;
  /** Suggested default point value; the on-board value lives on the slot. */
  defaultValue: number;
  createdAt: string;
  updatedAt: string;
}

/** A reusable grouping/tag for questions. */
export interface Category {
  id: string;
  name: string;
  createdAt: string;
}

/** A category with its questions loaded (library view). */
export interface CategoryWithQuestions extends Category {
  questions: Question[];
}

/** Places a library question at a position on a board, with this board's value. */
export interface BoardSlot {
  id: string;
  boardId: string;
  questionId: string;
  columnLabel: string;
  column: number;
  row: number;
  value: number;
  isDailyDouble: boolean;
}

/** A slot with its referenced question loaded (for display/play). */
export interface BoardSlotWithQuestion extends BoardSlot {
  question: Question;
}

/** A complete authored Jackpardy board: an arrangement of slots. */
export interface JackpardyBoard {
  id: string;
  name: string;
  slots: BoardSlotWithQuestion[];
  createdAt: string;
  updatedAt: string;
}

/** Summary shape for listing boards without loading their full contents. */
export interface BoardSummary {
  id: string;
  name: string;
  slotCount: number;
  createdAt: string;
  updatedAt: string;
}

/**
 * Live Jackpardy game state (ephemeral, in the running session — not the DB).
 * The board grid is derived from the chosen JackpardyBoard; each cell tracks whether
 * it's been used. `activeClue` is the clue currently revealed, if any.
 */

/** One cell on the live board grid. `answer` is host-only (stripped for others). */
export interface LiveCell {
  slotId: string;
  column: number;
  row: number;
  columnLabel: string;
  value: number;
  isDailyDouble: boolean;
  /** true once this clue has been played (shows dark/used on the board). */
  used: boolean;
}

/** The clue currently revealed to the room. */
export interface ActiveClue {
  slotId: string;
  columnLabel: string;
  value: number;
  isDailyDouble: boolean;
  type: QuestionType;
  prompt: string;
  mediaUrl?: string;
  /** The correct answer — ONLY included in the host's snapshot, never players/board. */
  answer?: string;
  /** Daily Double only: the wager once set by the host (null until entered). */
  ddWager?: number | null;
  /** Daily Double only: the player the wager is for (null until chosen). */
  ddPlayerId?: string | null;
}

/**
 * Final Jackpardy sub-phase (within phase === "final"):
 *  - "wager":  category shown; players enter wagers on their phones.
 *  - "clue":   clue revealed; players type their answers.
 *  - "reveal": host reveals + judges each player's wager/answer.
 */
export type FinalPhase = "wager" | "clue" | "reveal";

/** One player's Final Jackpardy entry (wager + typed answer + whether submitted). */
export interface FinalEntry {
  playerId: string;
  wager: number | null;
  answer: string | null;
  /** Whether the host has already judged this entry (reveal phase). */
  judged: boolean;
}

/** Final Jackpardy view. The clue prompt is shown only from the "clue" sub-phase on;
 *  the answer is host-only. */
export interface FinalView {
  phase: FinalPhase;
  category: string;
  /** Shown from the "clue" sub-phase onward (empty string during "wager"). */
  prompt: string;
  /** Host-only correct answer. */
  answer?: string;
  entries: FinalEntry[];
}

/** Live Jackpardy view carried in the session snapshot when a Jackpardy game is active. */
export interface JackpardyView {
  mode: "jackpardy";
  boardName: string;
  /** Distinct column headings in order (for rendering the grid). */
  columns: string[];
  cells: LiveCell[];
  activeClue: ActiveClue | null;
  /**
   * Phase of play:
   *  - "board": choosing a clue
   *  - "clue": a clue is revealed (buzzer may be armed)
   *  - "roundComplete": all clues used; host advances to the next round or Final
   *  - "final": Final Jackpardy round
   */
  phase: "board" | "clue" | "roundComplete" | "final";
  /** 1-based current round number. */
  round: number;
  /** Total rounds configured (1 or 2). */
  totalRounds: number;
  /** true when there's a further board round to advance to. */
  hasNextRound: boolean;
  /** true if a Final Jackpardy question was configured up front. */
  finalConfigured: boolean;
  /** Final Jackpardy state, present once phase === "final". */
  final: FinalView | null;
}

/** A player as tracked in a live session (not persisted long-term). */
export interface Player {
  id: string;
  name: string;
  /** null when playing solo; otherwise the team they joined/created. */
  teamId: string | null;
  /** Individual running score. Team score is the sum of its members. */
  score: number;
  connected: boolean;
}

/** A team is created/joined by players in the lobby. Solo players have no team. */
export interface Team {
  id: string;
  name: string;
}
