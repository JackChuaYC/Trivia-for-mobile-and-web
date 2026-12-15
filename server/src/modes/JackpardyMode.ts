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
  selectClue(slotId: string): { ok: boolean; message?: string } {
    if (this.phase !== "board") return { ok: false, message: "Finish the current clue first" };
    const cell = this.cells.find((c) => c.slotId === slotId);
    if (!cell) return { ok: false, message: "Unknown clue" };
    if (cell.used) return { ok: false, message: "That clue is already used" };
    this.activeSlotId = slotId;
    this.phase = "clue";
    return { ok: true };
  }

  /** Dismiss the active clue without marking it used (host changed their mind). */
  closeClue(): void {
    this.activeSlotId = null;
    this.phase = "board";
  }

  /**
   * Resolve the active clue as judged. Marks it used and returns to the board.
   * Returns the signed score delta to apply (+value correct, -value wrong), using
   * `customAmount` if provided. The session applies the delta to the player.
   */
  judgeActive(correct: boolean, customAmount?: number): { ok: boolean; delta: number; message?: string } {
    const cell = this.activeCell();
    if (!cell) return { ok: false, delta: 0, message: "No active clue" };
    const magnitude = customAmount ?? cell.value;
    const delta = correct ? magnitude : -magnitude;
    cell.used = true;
    this.activeSlotId = null;
    this.phase = "board";
    return { ok: true, delta };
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
        prompt: cell.prompt,
        mediaUrl: cell.mediaUrl,
        // The answer is HOST-ONLY. Never include it for players/board.
        answer: isHost ? cell.answer : undefined,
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
