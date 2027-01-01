/**
 * Core domain types shared between client and server.
 * Defined once here so a change to a shape is caught on both sides at compile time.
 */

/** Which game mode a session is running. New modes are added here + a GameMode impl on the server. */
export type GameModeId = "jackpardy" | "roulette";

/** RuLEEtte: a wheel position's inner-layer kind (revealed on the 2nd landing). */
export type RouletteInnerType = "prompt" | "modifier";

/** RuLEEtte: a host-authored wheel position (the "onion": outer rule + inner prompt/modifier). */
export interface RoulettePosition {
  id: string;
  rule: string;
  innerType: RouletteInnerType;
  innerText: string;
  order: number;
  createdAt: string;
  updatedAt: string;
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
