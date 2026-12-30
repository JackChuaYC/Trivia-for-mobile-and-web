/**
 * JackpardyMode — the Jeopardy-style game flow (mode 1).
 *
 * Owns the live board(s), the currently revealed clue, round progression, and the
 * Final Jackpardy round. Judging/score deltas are returned to the session, which
 * applies them to players — this class stays focused on game rules.
 *
 * PR 5a: board load, clue reveal/close, value-aware judging (correct/wrong/custom).
 * PR 5b: Daily Double wagers + automatic steal.
 * PR 5c: up to 2 board rounds (round 2 values doubled) + Final Jackpardy.
 */
import type {
  JackpardyBoard,
  JackpardyView,
  LiveCell,
  ActiveClue,
  FinalView,
  FinalEntry,
  FinalPhase,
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

/** One board round: its name, columns, and cells (with per-round scaled values). */
interface Round {
  boardName: string;
  columns: string[];
  cells: InternalCell[];
}

/** The Final Jackpardy question + live per-player state. */
interface FinalState {
  category: string;
  prompt: string;
  answer: string;
  phase: FinalPhase;
  entries: Map<string, { wager: number | null; answer: string | null; judged: boolean }>;
}

/** Final question content, picked by the host up front. */
export interface FinalQuestionInput {
  category: string;
  prompt: string;
  answer: string;
}

export class JackpardyMode implements GameMode {
  readonly id = "jackpardy" as const;

  private readonly rounds: Round[];
  private currentRound = 0;
  // "board" | "clue": within a board round. "roundComplete": board done, awaiting
  // advance. "final": Final Jackpardy.
  private phase: "board" | "clue" | "roundComplete" | "final" = "board";
  private activeSlotId: string | null = null;

  private ddWager: number | null = null;
  private ddPlayerId: string | null = null;

  private readonly finalQuestion: FinalQuestionInput | null;
  private final: FinalState | null = null;

  /**
   * @param boards  1 or 2 boards (rounds), in play order.
   * @param finalQuestion optional Final Jackpardy question.
   * Round N values are scaled by 2^(N-1): round 1 as authored, round 2 doubled.
   */
  constructor(boards: JackpardyBoard[], finalQuestion?: FinalQuestionInput) {
    this.rounds = boards.map((board, roundIdx) => {
      const multiplier = Math.pow(2, roundIdx); // round 1 = x1, round 2 = x2
      const colByIndex = new Map<number, string>();
      for (const s of board.slots) {
        if (!colByIndex.has(s.column)) colByIndex.set(s.column, s.columnLabel);
      }
      const columns = [...colByIndex.entries()].sort((a, b) => a[0] - b[0]).map(([, l]) => l);
      const cells: InternalCell[] = board.slots.map((s) => ({
        slotId: s.id,
        column: s.column,
        row: s.row,
        columnLabel: s.columnLabel,
        value: s.value * multiplier,
        isDailyDouble: s.isDailyDouble,
        used: false,
        type: s.question.type,
        prompt: s.question.prompt,
        mediaUrl: s.question.mediaUrl,
        answer: s.question.answer,
      }));
      return { boardName: board.name, columns, cells };
    });
    this.finalQuestion = finalQuestion ?? null;
  }

  // ---- Queries ----

  private round(): Round {
    return this.rounds[this.currentRound];
  }

  private activeCell(): InternalCell | null {
    if (!this.activeSlotId) return null;
    return this.round().cells.find((c) => c.slotId === this.activeSlotId) ?? null;
  }

  private allCellsUsed(): boolean {
    return this.round().cells.every((c) => c.used);
  }

  private hasNextRound(): boolean {
    return this.currentRound < this.rounds.length - 1;
  }

  /** True if the Final round is available (configured + on the last board round done). */
  canStartFinal(): boolean {
    return this.finalQuestion !== null && !this.hasNextRound() && this.phase === "roundComplete";
  }

  isActiveDailyDouble(): boolean {
    return this.activeCell()?.isDailyDouble ?? false;
  }

  dailyDoubleState(): { playerId: string | null; wager: number | null } {
    return { playerId: this.ddPlayerId, wager: this.ddWager };
  }

  // ---- Board transitions ----

  selectClue(slotId: string): { ok: boolean; message?: string; isDailyDouble?: boolean } {
    if (this.phase !== "board") return { ok: false, message: "Finish the current clue first" };
    const cell = this.round().cells.find((c) => c.slotId === slotId);
    if (!cell) return { ok: false, message: "Unknown clue" };
    if (cell.used) return { ok: false, message: "That clue is already used" };
    this.activeSlotId = slotId;
    this.phase = "clue";
    this.ddWager = null;
    this.ddPlayerId = null;
    return { ok: true, isDailyDouble: cell.isDailyDouble };
  }

  setDailyDoubleWager(playerId: string, wager: number): { ok: boolean; message?: string } {
    const cell = this.activeCell();
    if (!cell) return { ok: false, message: "No active clue" };
    if (!cell.isDailyDouble) return { ok: false, message: "Active clue is not a Daily Double" };
    this.ddWager = wager;
    this.ddPlayerId = playerId;
    return { ok: true };
  }

  closeClue(): void {
    this.activeSlotId = null;
    this.phase = this.allCellsUsed() ? "roundComplete" : "board";
    this.ddWager = null;
    this.ddPlayerId = null;
  }

  judgeActive(
    correct: boolean,
    customAmount?: number
  ): { ok: boolean; delta: number; resolved: boolean; message?: string } {
    const cell = this.activeCell();
    if (!cell) return { ok: false, delta: 0, resolved: false, message: "No active clue" };

    const finishClue = () => {
      cell.used = true;
      this.activeSlotId = null;
      this.ddWager = null;
      this.ddPlayerId = null;
      // If that was the last clue of the round, go to the interstitial.
      this.phase = this.allCellsUsed() ? "roundComplete" : "board";
    };

    if (cell.isDailyDouble) {
      if (this.ddWager === null) {
        return { ok: false, delta: 0, resolved: false, message: "Enter the Daily Double wager first" };
      }
      const delta = correct ? this.ddWager : -this.ddWager;
      finishClue();
      return { ok: true, delta, resolved: true };
    }

    const magnitude = customAmount ?? cell.value;
    if (correct) {
      finishClue();
      return { ok: true, delta: magnitude, resolved: true };
    }
    // Wrong on a normal clue: penalty, but keep the clue open for a steal.
    return { ok: true, delta: -magnitude, resolved: false };
  }

  // ---- Round progression ----

  /** Advance to the next board round. Returns false if there isn't one. */
  nextRound(): { ok: boolean; message?: string } {
    if (this.phase !== "roundComplete") return { ok: false, message: "Round is not complete yet" };
    if (!this.hasNextRound()) return { ok: false, message: "No further board rounds" };
    this.currentRound += 1;
    this.phase = "board";
    this.activeSlotId = null;
    return { ok: true };
  }

  // ---- Final Jackpardy ----

  /** Begin Final Jackpardy for the given (eligible) player ids. */
  startFinal(playerIds: string[]): { ok: boolean; message?: string } {
    if (!this.finalQuestion) return { ok: false, message: "No Final Jackpardy question configured" };
    if (this.hasNextRound()) return { ok: false, message: "Finish all board rounds first" };
    this.final = {
      category: this.finalQuestion.category,
      prompt: this.finalQuestion.prompt,
      answer: this.finalQuestion.answer,
      phase: "wager",
      entries: new Map(playerIds.map((id) => [id, { wager: null, answer: null, judged: false }])),
    };
    this.phase = "final";
    return { ok: true };
  }

  setFinalWager(playerId: string, wager: number): { ok: boolean; message?: string } {
    if (!this.final || this.final.phase !== "wager") {
      return { ok: false, message: "Wagering is closed" };
    }
    const entry = this.final.entries.get(playerId);
    if (!entry) return { ok: false, message: "You are not in the Final round" };
    entry.wager = wager;
    return { ok: true };
  }

  setFinalAnswer(playerId: string, answer: string): { ok: boolean; message?: string } {
    if (!this.final || this.final.phase !== "clue") {
      return { ok: false, message: "Answers are closed" };
    }
    const entry = this.final.entries.get(playerId);
    if (!entry) return { ok: false, message: "You are not in the Final round" };
    entry.answer = answer;
    return { ok: true };
  }

  /** Advance the Final sub-phase: wager -> clue -> reveal. */
  finalAdvance(): { ok: boolean; message?: string } {
    if (!this.final) return { ok: false, message: "Final has not started" };
    if (this.final.phase === "wager") this.final.phase = "clue";
    else if (this.final.phase === "clue") this.final.phase = "reveal";
    else return { ok: false, message: "Final is already at the reveal step" };
    return { ok: true };
  }

  /** Judge one player's Final answer. Returns the signed delta (±their wager). */
  judgeFinal(playerId: string, correct: boolean): { ok: boolean; delta: number; message?: string } {
    if (!this.final || this.final.phase !== "reveal") {
      return { ok: false, delta: 0, message: "Not at the Final reveal step" };
    }
    const entry = this.final.entries.get(playerId);
    if (!entry) return { ok: false, delta: 0, message: "Player not in the Final round" };
    const wager = entry.wager ?? 0;
    entry.judged = true;
    return { ok: true, delta: correct ? wager : -wager };
  }

  // ---- View ----

  view({ isHost }: { isHost: boolean }): JackpardyView {
    const round = this.round();
    const cells: LiveCell[] = round.cells.map((c) => ({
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
      const hideForDd = cell.isDailyDouble && this.ddWager === null && !isHost;
      activeClue = {
        slotId: cell.slotId,
        columnLabel: cell.columnLabel,
        value: cell.value,
        isDailyDouble: cell.isDailyDouble,
        type: cell.type,
        prompt: hideForDd ? "" : cell.prompt,
        mediaUrl: hideForDd ? undefined : cell.mediaUrl,
        answer: isHost ? cell.answer : undefined, // host-only
        ddWager: cell.isDailyDouble ? this.ddWager : undefined,
        ddPlayerId: cell.isDailyDouble ? this.ddPlayerId : undefined,
      };
    }

    let final: FinalView | null = null;
    if (this.final) {
      const entries: FinalEntry[] = [...this.final.entries.entries()].map(([playerId, e]) => ({
        playerId,
        // Wagers/answers are visible to the host always; to players only their own is
        // relevant, but we expose them room-wide only from the reveal step to avoid
        // leaking answers mid-round.
        wager: isHost || this.final!.phase === "reveal" ? e.wager : null,
        answer: isHost || this.final!.phase === "reveal" ? e.answer : null,
        judged: e.judged,
      }));
      final = {
        phase: this.final.phase,
        category: this.final.category,
        // The clue prompt appears from the "clue" sub-phase on; hidden during "wager".
        prompt: this.final.phase === "wager" ? "" : this.final.prompt,
        answer: isHost ? this.final.answer : undefined, // host-only
        entries,
      };
    }

    return {
      mode: "jackpardy",
      boardName: round.boardName,
      columns: round.columns,
      cells,
      activeClue,
      phase: this.phase,
      round: this.currentRound + 1,
      totalRounds: this.rounds.length,
      hasNextRound: this.hasNextRound(),
      finalConfigured: this.finalQuestion !== null,
      final,
    };
  }
}
