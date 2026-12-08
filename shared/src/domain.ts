/**
 * Core domain types shared between client and server.
 * Defined once here so a change to a shape is caught on both sides at compile time.
 */

/** Which game mode a session is running. New modes are added here + a GameMode impl on the server. */
export type GameModeId = "jackpardy"; // "roulette" to be added later.

/** Media/content type of a question. Verbal answers are judged by the host for all of these. */
export type QuestionType = "text" | "image" | "audio" | "video";

/** Role of a connected socket within a session. */
export type Role = "host" | "player";

/** A persisted trivia question (lives in the DB, owned by the host). */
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
  /** Point value on the board. */
  value: number;
  /** Whether this square is a Daily Double (player may wager). */
  isDailyDouble: boolean;
  /** Ordering within its category (ascending point values). */
  order: number;
}

/** A category groups questions into a board column. */
export interface Category {
  id: string;
  boardId: string;
  name: string;
  order: number;
  questions: Question[];
}

/** A complete authored Jackpardy board (categories × questions). */
export interface Board {
  id: string;
  name: string;
  categories: Category[];
  createdAt: string;
  updatedAt: string;
}

/** Summary shape for listing boards without loading their full contents. */
export interface BoardSummary {
  id: string;
  name: string;
  categoryCount: number;
  questionCount: number;
  createdAt: string;
  updatedAt: string;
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
