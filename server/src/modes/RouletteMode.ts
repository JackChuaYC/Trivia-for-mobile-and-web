/**
 * RouletteMode — the RuLEEtte game flow (mode 2).
 *
 * Owns the wheel (onion positions + shared reveal state), each player's accumulated
 * cards (rules + modifiers), the active (unlocked) player, the game-end-armed flag,
 * and the server-authoritative spin. GameSession still owns players/teams/scores;
 * this mode receives the player list when building its view and when spinning.
 *
 * Onion lifecycle per slot (shared/global). Every position is a 3-layer onion;
 * there is NO separate game-end slot — the innermost layer of every onion IS Game End:
 *   fresh  -> 1st landing: the RULE attaches to the spinning player; state -> ruleTaken
 *   ruleTaken -> 2nd landing (any player): the INNER triggers:
 *       prompt   -> one-off (host judges points separately); state -> spent
 *       modifier -> a card attaches to the landing player;   state -> spent
 *   spent  -> the Game End CORE is now exposed. Landing here:
 *       - host has armed Game End -> the game ends.
 *       - not armed               -> a dud (host re-spins).
 *
 * So the game can only end when BOTH: a slot is spent (its Game End core is revealed)
 * AND the host has toggled Game End on. Spin probability is uniform across all slots
 * the whole game; the arm toggle only changes what a spent-slot landing DOES.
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

/** Internal per-slot state. Every slot is a full onion (rule / inner / Game End core). */
interface Slot {
  index: number;
  positionId: string;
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
    // Build the wheel: one slot per authored position (in order). There is no separate
    // game-end slot — Game End is the innermost layer of every onion.
    const ordered = [...positions].sort((a, b) => a.order - b.order);
    this.slots = ordered.map((p, i) => ({
      index: i,
      positionId: p.id,
      state: "fresh" as RoulettePositionState,
      rule: p.rule,
      innerType: p.innerType,
      innerText: p.innerText,
    }));
    // The host starts with the "host" rule (host is a player too).
    if (opts?.hostId) {
      this.cards.set(opts.hostId, [{ id: crypto.randomUUID(), text: "The Host", kind: "rule" }]);
    }
  }

  // ---- Queries ----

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
   * Resolve a spin for `playerId`. Picks a landing slot uniformly from all slots,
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
    // Uniform draw across ALL slots, the whole game. The Game End core only matters on
    // a spent slot, and only when the host has armed it (handled below).
    const landing = this.slots[crypto.randomInt(this.slots.length)];

    // Apply onion lifecycle + build the result.
    let result: RouletteResult;
    if (landing.state === "fresh") {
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
    } else if (this.gameEndArmed) {
      // spent + Game End armed: the exposed core ends the game.
      this.phase = "gameover";
      result = { slotIndex: landing.index, kind: "end", text: "GAME END", playerId };
    } else {
      // spent but Game End not armed: a dud — still show where it landed.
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
      // The wheel segment peels with the onion lifecycle:
      //   fresh     -> the RULE (teal)
      //   ruleTaken -> the INNER layer: prompt (terracotta) / modifier (mustard)
      //   spent     -> the GAME END core (maroon)
      const kind: RouletteSlot["kind"] =
        s.state === "fresh"
          ? "rule"
          : s.state === "ruleTaken"
            ? s.innerType === "modifier"
              ? "modifier"
              : "prompt"
            : "end";

      const label =
        s.state === "fresh"
          ? s.rule
          : s.state === "ruleTaken"
            ? s.innerText
            : "GAME END";

      return {
        index: s.index,
        positionId: s.positionId,
        // "Game End" is the exposed innermost layer of a spent onion (no separate slot).
        isGameEnd: s.state === "spent",
        state: s.state,
        label,
        kind,
        rule: s.rule,
        // Inner text is shown once the rule is taken (or always to the host).
        innerText: s.state !== "fresh" || isHost ? s.innerText : undefined,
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
