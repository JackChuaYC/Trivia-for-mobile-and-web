/**
 * GameMode — the Strategy interface the session engine talks to.
 *
 * GameSession stays generic (players, teams, buzzer, scores). A GameMode owns the
 * game-specific flow and contributes a "view" to the session snapshot. Adding a new
 * mode (e.g. Roulette) later = a new class implementing this interface; the session
 * and networking code don't change.
 *
 * The view is role-aware: the host's view may include secrets (e.g. the clue answer)
 * that the player/board views must not.
 */
import type { JackpardyView } from "@jackpardy/shared";

/** Union of all mode views. Only Jackpardy exists today. */
export type GameView = JackpardyView;

export interface GameMode {
  /** Stable id of the mode (matches GameModeId in shared). */
  readonly id: "jackpardy";

  /** Build the view sent to clients. `isHost` toggles inclusion of host-only secrets. */
  view(opts: { isHost: boolean }): GameView;
}
