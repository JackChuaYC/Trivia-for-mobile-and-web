/**
 * RouletteMode — the RuLEEtte game flow (mode 2).
 *
 * Owns the wheel (onion positions + shared reveal state), each player's accumulated
 * cards (rules + modifiers), the active (unlocked) player, the game-end-armed flag,
 * and the server-authoritative spin. GameSession still owns players/teams/scores;
 * this mode receives the player list when building its view and when spinning.
 *
 * Onion lifecycle per slot (shared/global):
 *   fresh  -> 1st landing: the RULE attaches to the spinning player; state -> ruleTaken
 *   ruleTaken -> 2nd landing (any player): the INNER triggers:
 *       prompt   -> one-off (host judges points separately); state -> spent
 *       modifier -> a card attaches to the landing player;   state -> spent
 *   spent  -> further landings are a dud (host re-spins)
 *   game-end slot -> ends the game (only reachable once armed)
 *
 * Game-changing modifier EFFECTS are deferred (design doc §7); a "modifier" here is a
 * simple attach-only card.
 */
import crypto from "node:crypto";
import type {
  RoulettePosition,
  RouletteView,
  RouletteSlot,
  RoulettePositionState,
  RouletteCard,
  RouletteResult,
  RoulettePlayerView,
  RouletteInnerType,
  Player,
} from "@jackpardy/shared";
import type { GameMode } from "./GameMode.js";

/** Internal per-slot state. */
interface Slot {
  index: number;
  positionId: string | null; // null for the game-end slot
  isGameEnd: boolean;
  state: RoulettePositionState;
  rule: string;
  innerType: RouletteInnerType | null;
  innerText: string;
}

type Phase = "ready" | "spinning" | "revealed" | "gameover";

export class RouletteMode implements GameMode {
  readonly id = "roulette" as const;

  private slots: Slot[];
  /** cards per playerId (rules + modifiers accumulated). */
  private cards = new Map<string, RouletteCard[]>();
  private activePlayerId: string | null = null;
  private gameEndArmed = false;
  private phase: Phase = "ready";

  // Spin result + animation target (authoritative; clients animate to it).
  private targetRotation = 0;
  private spinNonce = 0;
  private result: RouletteResult | null = null;

  constructor(positions: RoulettePosition[], opts?: { hostId?: string }) {
    // Build the wheel: one slot per authored position (in order) + a game-end slot.
    const ordered = [...positions].sort((a, b) => a.order - b.order);
    this.slots = ordered.map((p, i) => ({
      index: i,
      positionId: p.id,
      isGameEnd: false,
      state: "fresh" as RoulettePositionState,
      rule: p.rule,
      innerType: p.innerType,
      innerText: p.innerText,
    }));
    // Game-end is the last slot.
    this.slots.push({
      index: this.slots.length,
      positionId: null,
      isGameEnd: true,
      state: "fresh",
      rule: "GAME END",
      innerType: null,
      innerText: "",
    });
    // The host starts with the "host" rule (host is a player too).
    if (opts?.hostId) {
      this.cards.set(opts.hostId, [{ id: crypto.randomUUID(), text: "The Host", kind: "rule" }]);
    }
  }

  // ---- Queries ----

  /** Number of slots currently reachable by a spin (excludes game-end unless armed). */
  private reachableSlots(): Slot[] {
    return this.slots.filter((s) => !s.isGameEnd || this.gameEndArmed);
  }

  private cardsFor(playerId: string): RouletteCard[] {
    let list = this.cards.get(playerId);
    if (!list) {
      list = [];
      this.cards.set(playerId, list);
    }
    return list;
  }

  // ---- Host controls ----

  isActivePlayer(playerId: string): boolean {
    return this.activePlayerId === playerId;
  }

  unlock(playerId: string | null): void {
    this.activePlayerId = playerId;
    if (this.phase === "revealed" || this.phase === "gameover") {
      // Starting a new turn clears the last result display back to ready.
      if (this.phase !== "gameover") this.phase = "ready";
    }
  }

  armGameEnd(armed: boolean): void {
    this.gameEndArmed = armed;
  }

  /** Transfer a rule card from one player to another (host-only). */
  transferCard(fromPlayerId: string, toPlayerId: string, cardId: string): { ok: boolean; message?: string } {
    const from = this.cardsFor(fromPlayerId);
    const idx = from.findIndex((c) => c.id === cardId);
    if (idx === -1) return { ok: false, message: "Card not found on that player" };
    const [card] = from.splice(idx, 1);
    this.cardsFor(toPlayerId).push(card);
    return { ok: true };
  }

  // ---- Spin (server-authoritative) ----

  /**
   * Resolve a spin for `playerId`. Picks a landing slot uniformly from reachable slots,
   * applies the onion lifecycle, computes the animation rotation, and returns the result.
   * The caller (session) checks that playerId === activePlayerId before calling.
   */
  spin(playerId: string): {
    ok: boolean;
    message?: string;
    slotIndex: number;
    targetRotation: number;
    spinNonce: number;
  } {
    if (this.phase === "gameover") {
      return { ok: false, message: "Game is over", slotIndex: 0, targetRotation: this.targetRotation, spinNonce: this.spinNonce };
    }
    const reachable = this.reachableSlots();
    const landing = reachable[crypto.randomInt(reachable.length)];

    // Apply onion lifecycle + build the result.
    let result: RouletteResult;
    if (landing.isGameEnd) {
      this.phase = "gameover";
      result = { slotIndex: landing.index, kind: "end", text: "GAME END", playerId };
    } else if (landing.state === "fresh") {
      // 1st landing: rule attaches to the spinning player.
      this.cardsFor(playerId).push({ id: crypto.randomUUID(), text: landing.rule, kind: "rule" });
      landing.state = "ruleTaken";
      this.phase = "revealed";
      result = { slotIndex: landing.index, kind: "rule", text: landing.rule, playerId };
    } else if (landing.state === "ruleTaken") {
      // 2nd landing: inner triggers.
      if (landing.innerType === "modifier") {
        this.cardsFor(playerId).push({ id: crypto.randomUUID(), text: landing.innerText, kind: "modifier" });
      }
      landing.state = "spent";
      this.phase = "revealed";
      result = {
        slotIndex: landing.index,
        kind: landing.innerType === "modifier" ? "modifier" : "prompt",
        text: landing.innerText,
        playerId,
      };
    } else {
      // spent: a dud — still show where it landed.
      this.phase = "revealed";
      result = { slotIndex: landing.index, kind: "prompt", text: "Already used — spin again", playerId };
    }

    // Compute the animation rotation: whole turns + align the landing slot to the
    // 3 o'clock pointer (90deg), matching the stage's pointerAngle.
    const n = this.slots.length;
    const wedge = 360 / n;
    const resting = 90 - (landing.index + 0.5) * wedge;
    const base = Math.ceil(this.targetRotation / 360) * 360;
    this.targetRotation = base + 5 * 360 + resting;
    this.spinNonce += 1;
    this.result = result;
    // Lock the wheel after a spin (host must unlock the next player).
    this.activePlayerId = null;

    return {
      ok: true,
      slotIndex: landing.index,
      targetRotation: this.targetRotation,
      spinNonce: this.spinNonce,
    };
  }

  // ---- View ----

  view({ isHost }: { isHost: boolean }, players: Player[] = []): RouletteView {
    const slots: RouletteSlot[] = this.slots.map((s) => {
      const revealed = s.state !== "fresh";
      const kind: RouletteSlot["kind"] = s.isGameEnd
        ? "end"
        : !revealed
          ? "rule"
          : s.innerType === "modifier"
            ? "modifier"
            : "prompt";
      return {
        index: s.index,
        positionId: s.positionId,
        isGameEnd: s.isGameEnd,
        state: s.state,
        // Segment label: "GAME END", else the rule (short) — always show the rule text
        // on the wheel so players can read the board (rules aren't secret).
        label: s.isGameEnd ? "GAME END" : s.rule,
        kind,
        rule: s.rule,
        // Inner text is shown once the rule is taken (or always to the host).
        innerText: revealed || isHost ? s.innerText : undefined,
        innerType: s.innerType ?? undefined,
      };
    });

    const playerViews: RoulettePlayerView[] = players.map((p) => ({
      id: p.id,
      name: p.name,
      canSpin: p.id === this.activePlayerId,
      cards: this.cardsFor(p.id),
    }));

    return {
      mode: "roulette",
      phase: this.phase,
      slots,
      players: playerViews,
      activePlayerId: this.activePlayerId,
      targetRotation: this.targetRotation,
      spinNonce: this.spinNonce,
      result: this.result,
      // gameEndArmed is a host-only detail (players shouldn't know it's armed).
      gameEndArmed: isHost ? this.gameEndArmed : undefined,
    };
  }
}
