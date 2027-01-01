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
import type { JackpardyView, RouletteView, GameModeId, Player } from "@jackpardy/shared";

/** Union of all mode views (discriminated by `mode`). */
export type GameView = JackpardyView | RouletteView;

export interface GameMode {
  /** Stable id of the mode (matches GameModeId in shared). */
  readonly id: GameModeId;

  /**
   * Build the view sent to clients. `isHost` toggles host-only secrets. `players` is
   * the session's current player list (some modes, e.g. Roulette, render per-player
   * state like cards + whose turn); modes that don't need it can ignore it.
   */
  view(opts: { isHost: boolean }, players: Player[]): GameView;
}
