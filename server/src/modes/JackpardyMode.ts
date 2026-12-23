/**
 * JackpardyMode — the Jeopardy-style game flow (mode 1).
 *
 * Owns the live board (cells + used state), the currently revealed clue, and the
 * phase of play. Judging applies score deltas via a callback supplied by the session,
 * so this class stays focused on game rules and doesn't reach into player storage.
 *
 * PR 5a: board load, clue reveal/close, value-aware judging (correct/wrong/custom).
 * PR 5b adds Daily Double wagers + automatic steal. PR 5c adds Final Jackpardy.
 */
import type {
  JackpardyBoard,
  JackpardyView,
  LiveCell,
  ActiveClue,
  QuestionType,
} from "@jackpardy/shared";
import type { GameMode } from "./GameMode.js";

/** Internal cell: the live grid cell plus the full clue data (incl. answer). */
interface InternalCell extends LiveCell {
  type: QuestionType;
  prompt: string;
  mediaUrl?: string;
  answer: string;
}

export class JackpardyMode implements GameMode {
  readonly id = "jackpardy" as const;

  private readonly boardName: string;
  private readonly columns: string[];
  private readonly cells: InternalCell[];
  private phase: "board" | "clue" | "final" = "board";
  private activeSlotId: string | null = null;

  // Daily Double sub-flow: the wager (host-entered) and the player it's for. A DD clue
  // must have both set before it can be judged; there is no buzzing for a DD.
  private ddWager: number | null = null;
  private ddPlayerId: string | null = null;

  constructor(board: JackpardyBoard) {
    this.boardName = board.name;
    // Distinct column headings in column order.
    const colByIndex = new Map<number, string>();
    for (const s of board.slots) {
      if (!colByIndex.has(s.column)) colByIndex.set(s.column, s.columnLabel);
    }
    this.columns = [...colByIndex.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([, label]) => label);

    this.cells = board.slots.map((s) => ({
      slotId: s.id,
      column: s.column,
      row: s.row,
      columnLabel: s.columnLabel,
      value: s.value,
      isDailyDouble: s.isDailyDouble,
      used: false,
      type: s.question.type,
      prompt: s.question.prompt,
      mediaUrl: s.question.mediaUrl,
      answer: s.question.answer,
    }));
  }

  // ---- Queries ----

  /** The value of the active clue, or null if none is revealed. */
  activeClueValue(): number | null {
    const cell = this.activeCell();
    return cell ? cell.value : null;
  }

  activePlayerTargetable(): boolean {
    return this.phase === "clue" && this.activeSlotId !== null;
  }

  private activeCell(): InternalCell | null {
    if (!this.activeSlotId) return null;
    return this.cells.find((c) => c.slotId === this.activeSlotId) ?? null;
  }

  // ---- Transitions ----

  /** Reveal a clue by slot id. Fails if used/unknown or not in board phase. */
  selectClue(slotId: string): { ok: boolean; message?: string; isDailyDouble?: boolean } {
    if (this.phase !== "board") return { ok: false, message: "Finish the current clue first" };
    const cell = this.cells.find((c) => c.slotId === slotId);
    if (!cell) return { ok: false, message: "Unknown clue" };
    if (cell.used) return { ok: false, message: "That clue is already used" };
    this.activeSlotId = slotId;
    this.phase = "clue";
    this.ddWager = null;
    this.ddPlayerId = null;
    return { ok: true, isDailyDouble: cell.isDailyDouble };
  }

  /** True if the active clue is a Daily Double. */
  isActiveDailyDouble(): boolean {
    return this.activeCell()?.isDailyDouble ?? false;
  }

  /**
   * Set the Daily Double wager + which player it's for (host-entered, any amount).
   * Required before a DD clue can be judged.
   */
  setDailyDoubleWager(playerId: string, wager: number): { ok: boolean; message?: string } {
    const cell = this.activeCell();
    if (!cell) return { ok: false, message: "No active clue" };
    if (!cell.isDailyDouble) return { ok: false, message: "Active clue is not a Daily Double" };
    this.ddWager = wager;
    this.ddPlayerId = playerId;
    return { ok: true };
  }

  /** The DD player + wager, if set (for the view / handler checks). */
  dailyDoubleState(): { playerId: string | null; wager: number | null } {
    return { playerId: this.ddPlayerId, wager: this.ddWager };
  }

  /** Dismiss the active clue without marking it used (host changed their mind). */
  closeClue(): void {
    this.activeSlotId = null;
    this.phase = "board";
    this.ddWager = null;
    this.ddPlayerId = null;
  }

  /**
   * Judge the active clue for a player.
   *
   * Returns { ok, delta, resolved }:
   *  - delta:   signed score change to apply to the player.
   *  - resolved: true if the clue is now finished (marked used, back to board);
   *              false if it stays open for a STEAL (wrong answer on a normal clue).
   *
   * Rules:
   *  - Daily Double: magnitude is the wager; always resolves (no steal). customAmount ignored.
   *  - Normal clue: magnitude is customAmount ?? value.
   *      correct -> resolve. wrong -> DO NOT resolve; the clue stays open so the host can
   *      re-open the buzzer for a steal (the session handles the lockout + re-arm).
   */
  judgeActive(
    correct: boolean,
    customAmount?: number
  ): { ok: boolean; delta: number; resolved: boolean; message?: string } {
    const cell = this.activeCell();
    if (!cell) return { ok: false, delta: 0, resolved: false, message: "No active clue" };

    if (cell.isDailyDouble) {
      if (this.ddWager === null) {
        return { ok: false, delta: 0, resolved: false, message: "Enter the Daily Double wager first" };
      }
      const delta = correct ? this.ddWager : -this.ddWager;
      cell.used = true;
      this.activeSlotId = null;
      this.phase = "board";
      this.ddWager = null;
      this.ddPlayerId = null;
      return { ok: true, delta, resolved: true };
    }

    const magnitude = customAmount ?? cell.value;
    if (correct) {
      cell.used = true;
      this.activeSlotId = null;
      this.phase = "board";
      return { ok: true, delta: magnitude, resolved: true };
    }
    // Wrong on a normal clue: apply the penalty but keep the clue open for a steal.
    return { ok: true, delta: -magnitude, resolved: false };
  }

  // ---- View ----

  view({ isHost }: { isHost: boolean }): JackpardyView {
    const cells: LiveCell[] = this.cells.map((c) => ({
      slotId: c.slotId,
      column: c.column,
      row: c.row,
      columnLabel: c.columnLabel,
      value: c.value,
      isDailyDouble: c.isDailyDouble,
      used: c.used,
    }));

    let activeClue: ActiveClue | null = null;
    const cell = this.activeCell();
    if (cell) {
      activeClue = {
        slotId: cell.slotId,
        columnLabel: cell.columnLabel,
        value: cell.value,
        isDailyDouble: cell.isDailyDouble,
        type: cell.type,
        // For a Daily Double, hide the clue prompt/media from players + board until the
        // wager has been set (classic DD: the wager is locked in before the clue is read).
        // The host always sees it.
        prompt:
          cell.isDailyDouble && this.ddWager === null && !isHost ? "" : cell.prompt,
        mediaUrl:
          cell.isDailyDouble && this.ddWager === null && !isHost ? undefined : cell.mediaUrl,
        // The answer is HOST-ONLY. Never include it for players/board.
        answer: isHost ? cell.answer : undefined,
        ddWager: cell.isDailyDouble ? this.ddWager : undefined,
        ddPlayerId: cell.isDailyDouble ? this.ddPlayerId : undefined,
      };
    }

    return {
      mode: "jackpardy",
      boardName: this.boardName,
      columns: this.columns,
      cells,
      activeClue,
      phase: this.phase,
    };
  }
}
