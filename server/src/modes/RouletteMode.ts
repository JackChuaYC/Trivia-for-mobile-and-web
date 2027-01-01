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
  RouletteEvent,
  RouletteAccusation,
  RouletteDelegatedTask,
  GameChangingModifierId,
  GoldenRuleView,
  Player,
} from "@jackpardy/shared";
import type { GameMode } from "./GameMode.js";
import {
  type MechanicsState,
  type HolderRef,
  makeCard,
  giveCard,
  applySwap,
  applyClone,
  applyFlip,
  applyLeft,
  applyAustralia,
  applyFreakyFriday,
  shredCard,
} from "./rouletteMechanics.js";

/** Internal per-slot state. Every slot is a full onion (rule / inner / Game End core). */
interface Slot {
  index: number;
  positionId: string;
  state: RoulettePositionState;
  rule: string;
  /** Optional authored inverse of the rule (for FLIP / AUSTRALIA once taken as a card). */
  flipText: string | null;
  innerType: RouletteInnerType | null;
  innerText: string;
  /** For a "gamechanger" inner: which built-in modifier the host should apply. */
  modifierId: GameChangingModifierId | null;
}

type Phase = "ready" | "spinning" | "revealed" | "gameover";

/** Display labels for the built-in game-changing modifiers (for results + the log). */
const GAMECHANGER_LABELS: Record<GameChangingModifierId, string> = {
  left: "LEFT",
  clone: "CLONE",
  flip: "FLIP",
  swap: "SWAP",
  australia: "AUSTRALIA",
  freakyFriday: "FREAKY FRIDAY",
};

export class RouletteMode implements GameMode {
  readonly id = "roulette" as const;

  private slots: Slot[];
  /** Mechanics state: per-player cards, host cards, golden rule, australia, turn order.
   *  Mutated by the pure reducers in rouletteMechanics.ts. */
  private mech: MechanicsState = {
    cards: new Map<string, RouletteCard[]>(),
    hostCards: [],
    goldenRule: null,
    australiaActive: false,
    turnOrder: [],
  };
  private activePlayerId: string | null = null;
  private gameEndArmed = false;
  private phase: Phase = "ready";
  /** The host's display name (they name themselves; defaults to "Host"). */
  private hostName = "Host";
  /** Activity log (most recent last), capped to the last N entries. */
  private events: RouletteEvent[] = [];
  private static readonly MAX_EVENTS = 40;
  /** Player-submitted accusations awaiting host adjudication. */
  private pendingAccusations: RouletteAccusation[] = [];
  /** A host-assigned delegated mechanic awaiting the assigned player's choice (one at a time). */
  private delegatedTask: {
    id: string;
    kind: "swap" | "give" | "clone" | "flip" | "shred";
    assignedPlayerId: string;
    otherId?: string; // player id or "host"
  } | null = null;

  // Spin result + animation target (authoritative; clients animate to it).
  private targetRotation = 0;
  private spinNonce = 0;
  private result: RouletteResult | null = null;

  constructor(positions: RoulettePosition[]) {
    // Build the wheel: one slot per authored position (in order). There is no separate
    // game-end slot — Game End is the innermost layer of every onion.
    const ordered = [...positions].sort((a, b) => a.order - b.order);
    this.slots = ordered.map((p, i) => ({
      index: i,
      positionId: p.id,
      state: "fresh" as RoulettePositionState,
      rule: p.rule,
      flipText: p.flipText ?? null,
      innerType: p.innerType,
      innerText: p.innerText,
      modifierId: p.modifierId ?? null,
    }));
    // The host starts with the "host" rule (the host is a card-holder too).
    this.mech.hostCards.push(makeCard("Host the show", "rule", { isHostRule: true }));
  }

  // ---- Queries ----

  private cardsFor(playerId: string): RouletteCard[] {
    let list = this.mech.cards.get(playerId);
    if (!list) {
      list = [];
      this.mech.cards.set(playerId, list);
    }
    return list;
  }

  /** Keep the mechanics turn-order ring in sync with the session's players. */
  private syncTurnOrder(players: Player[]): void {
    const ids = players.map((p) => p.id);
    // Preserve existing order; append newcomers; drop those who left.
    const kept = this.mech.turnOrder.filter((id) => ids.includes(id));
    const added = ids.filter((id) => !kept.includes(id));
    this.mech.turnOrder = [...kept, ...added];
    for (const id of ids) if (!this.mech.cards.has(id)) this.mech.cards.set(id, []);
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
    // The host can't disarm once every position is spent — Game End stays on.
    this.gameEndArmed = armed;
    this.autoArmIfAllSpent();
  }

  /**
   * Explicit rule: if ALL positions are spent (every Game End core is exposed), Game
   * End is armed automatically — there's nothing else left to land on, so the game must
   * be allowed to end. Idempotent; safe to call any time.
   */
  private autoArmIfAllSpent(): void {
    if (!this.gameEndArmed && this.slots.every((s) => s.state === "spent")) {
      this.gameEndArmed = true;
    }
  }

  /** Transfer a card between two holders (player / host / golden rule) — host-only. */
  transferCard(from: HolderRef, to: HolderRef, cardId: string): { ok: boolean; message?: string } {
    return giveCard(this.mech, from, to, cardId);
  }

  // ---- Game-changing modifiers (host-triggered; engine executes) ----

  left(picks: Record<string, string | null>) {
    const r = applyLeft(this.mech, picks);
    if (r.ok) this.log("modifier", "LEFT — players passed rules to the left");
    return r;
  }
  clone(source: HolderRef, cardId: string, target: HolderRef) {
    const r = applyClone(this.mech, source, cardId, target);
    if (r.ok) this.log("modifier", "CLONE — a rule was duplicated");
    return r;
  }
  flip(holder: HolderRef, cardId: string) {
    const r = applyFlip(this.mech, holder, cardId);
    if (r.ok) this.log("modifier", "FLIP — a rule was inverted");
    return r;
  }
  swap(a: HolderRef, aCardId: string, b: HolderRef, bCardId: string) {
    const r = applySwap(this.mech, a, aCardId, b, bCardId);
    if (r.ok) this.log("modifier", "SWAP — two cards were exchanged");
    return r;
  }
  australia() {
    const r = applyAustralia(this.mech);
    if (r.ok) this.log("modifier", "AUSTRALIA — every rule flipped");
    return r;
  }
  freakyFriday(aId: string, bId: string) {
    const r = applyFreakyFriday(this.mech, aId, bId);
    if (r.ok) this.log("modifier", "FREAKY FRIDAY — two players swapped rule sets");
    return r;
  }
  shred(holder: HolderRef, cardId: string) {
    const r = shredCard(this.mech, holder, cardId);
    if (r.ok) this.log("modifier", "SHRED — a rule was destroyed");
    return r;
  }

  /** Set (or clear) the Golden Rule's text directly (host authors it). */
  setGoldenRule(text: string | null, flipText?: string): void {
    this.mech.goldenRule = text ? makeCard(text, "rule", { flipText }) : null;
  }

  /** The host names themselves (shown on their board nameplate). Defaults to "Host". */
  setHostName(name: string): void {
    this.hostName = name.trim() || "Host";
  }

  /** The host's current display name. */
  hostDisplayName(): string {
    return this.hostName;
  }

  /** Append an entry to the activity log (capped). */
  private log(kind: RouletteEvent["kind"], text: string): void {
    this.events.push({ id: crypto.randomUUID(), at: new Date().toISOString(), text, kind });
    if (this.events.length > RouletteMode.MAX_EVENTS) {
      this.events.splice(0, this.events.length - RouletteMode.MAX_EVENTS);
    }
  }

  /**
   * A player submits an accusation from their phone: accuserId says accusedId broke the
   * rule with `ruleId` (a card on the accused, or "golden"). Snapshots the rule text and
   * queues it for the host to adjudicate. Names are resolved by the caller (handler).
   */
  submitAccusation(
    accuser: { id: string; name: string },
    accused: { id: string; name: string },
    ruleId: string
  ): { ok: boolean; message?: string } {
    if (accuser.id === accused.id) return { ok: false, message: "You can't accuse yourself." };
    // Find the cited rule's text on the accused. The accused can be a player, the host
    // seat (id "host"), or the Golden Rule (ruleId "golden").
    let ruleText: string | null = null;
    if (ruleId === "golden") ruleText = this.mech.goldenRule?.text ?? null;
    else if (accused.id === "host") ruleText = this.mech.hostCards.find((c) => c.id === ruleId)?.text ?? null;
    else ruleText = this.cardsFor(accused.id).find((c) => c.id === ruleId)?.text ?? null;
    if (ruleText === null) return { ok: false, message: "That rule is no longer on that player." };

    this.pendingAccusations.push({
      id: crypto.randomUUID(),
      accuserId: accuser.id,
      accuserName: accuser.name,
      accusedId: accused.id,
      accusedName: accused.name,
      ruleId,
      ruleText,
    });
    return { ok: true };
  }

  /**
   * Host adjudicates a queued accusation.
   *   VALID → accuser +1 and accused -1.
   *   FALSE → accuser -1 (the accused is unaffected).
   * The host seat ("host") carries no score, so any delta targeting it is skipped by the
   * caller. Returns the score deltas to apply and removes the accusation from the queue.
   */
  resolveAccusation(accusationId: string, valid: boolean): {
    ok: boolean;
    message?: string;
    accuserId?: string;
    accusedId?: string;
    accuserDelta?: number;
    accusedDelta?: number;
  } {
    const idx = this.pendingAccusations.findIndex((a) => a.id === accusationId);
    if (idx === -1) return { ok: false, message: "Accusation not found" };
    const [acc] = this.pendingAccusations.splice(idx, 1);
    const accuserDelta = valid ? 1 : -1;
    const accusedDelta = valid ? -1 : 0;
    this.log(
      "accusation",
      `${acc.accuserName} accused ${acc.accusedName} of "${acc.ruleText}" — ` +
        (valid ? `VALID (${acc.accuserName} +1, ${acc.accusedName} -1)` : `FALSE (${acc.accuserName} -1)`)
    );
    return { ok: true, accuserId: acc.accuserId, accusedId: acc.accusedId, accuserDelta, accusedDelta };
  }

  // ---- Delegated mechanics (host assigns; the player chooses the rules) ----

  /** Is there a delegated task already in flight? (one at a time) */
  hasDelegatedTask(): boolean {
    return this.delegatedTask !== null;
  }

  /**
   * Host assigns a delegated mechanic. `assignedPlayerId` is the player who will pick
   * the rule(s) on their phone; `otherId` is the counterparty holder (player id or
   * "host"), required for swap/give/clone. Validation of ids is done by the caller.
   */
  assignTask(
    kind: "swap" | "give" | "clone" | "flip" | "shred",
    assignedPlayerId: string,
    otherId?: string
  ): { ok: boolean; message?: string } {
    if (this.delegatedTask) return { ok: false, message: "A delegated task is already in progress." };
    // flip + shred act on the player's OWN rules — no counterparty needed.
    const soloKind = kind === "flip" || kind === "shred";
    if (!soloKind && !otherId) return { ok: false, message: "Pick the other player." };
    if (!soloKind && otherId === assignedPlayerId) {
      return { ok: false, message: "Pick two different participants." };
    }
    this.delegatedTask = { id: crypto.randomUUID(), kind, assignedPlayerId, otherId };
    return { ok: true };
  }

  /** Host cancels the in-flight delegated task. */
  cancelTask(): void {
    this.delegatedTask = null;
  }

  /** Cards for a holder ref used by delegated tasks ("host" or a player id). */
  private holderCardsById(id: string): RouletteCard[] {
    return id === "host" ? this.mech.hostCards : this.cardsFor(id);
  }

  private holderRefFor(id: string): HolderRef {
    return id === "host" ? { kind: "host" } : { kind: "player", id };
  }

  /**
   * The assigned player submits their rule choice(s), completing the task. `myCardId`
   * is a card on the assigned player; `otherCardId` is required only for swap (a card
   * on the other holder). Runs the matching reducer and clears the task.
   */
  submitTask(
    playerId: string,
    myCardId: string,
    otherCardId?: string
  ): { ok: boolean; message?: string } {
    const task = this.delegatedTask;
    if (!task) return { ok: false, message: "No task to complete." };
    if (task.assignedPlayerId !== playerId) return { ok: false, message: "This task isn't yours." };
    const me = this.holderRefFor(playerId);
    let res: { ok: boolean; message?: string };
    switch (task.kind) {
      case "flip":
        res = this.flip(me, myCardId);
        break;
      case "shred":
        res = this.shred(me, myCardId);
        break;
      case "give":
        res = this.transferCard(me, this.holderRefFor(task.otherId!), myCardId);
        break;
      case "clone":
        res = this.clone(me, myCardId, this.holderRefFor(task.otherId!));
        break;
      case "swap":
        if (!otherCardId) return { ok: false, message: "Pick a card from the other player too." };
        res = this.swap(me, myCardId, this.holderRefFor(task.otherId!), otherCardId);
        break;
      default:
        return { ok: false, message: "Unknown task." };
    }
    if (res.ok) this.delegatedTask = null;
    return res;
  }

  /** Build the public view of the delegated task (with name + card snapshots), or null. */
  private delegatedTaskView(players: Player[]): RouletteDelegatedTask | null {
    const t = this.delegatedTask;
    if (!t) return null;
    const nameOf = (id: string) =>
      id === "host" ? this.hostName : players.find((p) => p.id === id)?.name ?? "—";
    return {
      id: t.id,
      kind: t.kind,
      assignedPlayerId: t.assignedPlayerId,
      assignedPlayerName: nameOf(t.assignedPlayerId),
      otherId: t.otherId,
      otherName: t.otherId ? nameOf(t.otherId) : undefined,
      myCards: this.holderCardsById(t.assignedPlayerId),
      otherCards: t.kind === "swap" && t.otherId ? this.holderCardsById(t.otherId) : undefined,
    };
  }

  // ---- Spin (server-authoritative) ----

  /**
   * Resolve a spin for `playerId`. Picks a landing slot uniformly from all slots,
   * applies the onion lifecycle, computes the animation rotation, and returns the result.
   * The caller (session) checks that playerId === activePlayerId before calling.
   */
  spin(playerId: string) {
    return this.resolveSpin({ kind: "player", id: playerId }, playerId);
  }

  /** The host spins as a contestant — rules attach to the host seat (no score). */
  hostSpin() {
    return this.resolveSpin({ kind: "host" }, null);
  }

  /** Cards collected by a spin go to the spinner's holder (a player or the host seat). */
  private attach(holder: HolderRef, card: RouletteCard): void {
    if (holder.kind === "host") this.mech.hostCards.push(card);
    else if (holder.kind === "player") this.cardsFor(holder.id).push(card);
  }

  private resolveSpin(
    spinner: HolderRef,
    resultPlayerId: string | null
  ): {
    ok: boolean;
    message?: string;
    slotIndex: number;
    targetRotation: number;
    spinNonce: number;
  } {
    const playerId = resultPlayerId;
    if (this.phase === "gameover") {
      return { ok: false, message: "Game is over", slotIndex: 0, targetRotation: this.targetRotation, spinNonce: this.spinNonce };
    }

    // Rule: once EVERY position is spent (all Game End cores exposed), Game End is
    // armed automatically — there's nothing else left to land on.
    this.autoArmIfAllSpent();

    // Probability model:
    //  - Game End NOT armed: a spent position (its Game End core is exposed) has
    //    probability 0; the draw is uniform over the remaining positions.
    //  - Game End armed: uniform over ALL positions (spent ones can end the game).
    const pool = this.gameEndArmed
      ? this.slots
      : this.slots.filter((s) => s.state !== "spent");
    const landing = pool[crypto.randomInt(pool.length)];

    // Apply onion lifecycle + build the result.
    let result: RouletteResult;
    if (landing.state === "fresh") {
      // 1st landing: rule attaches to the spinning player. If AUSTRALIA is already
      // active, the newly-taken rule comes in flipped to match the table.
      const card = makeCard(landing.rule, "rule", { flipText: landing.flipText ?? undefined });
      if (this.mech.australiaActive && card.flipText !== undefined) {
        card.text = card.flipText;
        card.isFlipped = true;
      }
      this.attach(spinner, card);
      landing.state = "ruleTaken";
      this.phase = "revealed";
      result = { slotIndex: landing.index, kind: "rule", text: landing.rule, playerId };
    } else if (landing.state === "ruleTaken") {
      // 2nd landing: inner triggers.
      landing.state = "spent";
      this.phase = "revealed";
      if (landing.innerType === "modifier") {
        // Simple text modifier → attaches as a card.
        this.attach(spinner, makeCard(landing.innerText, "modifier"));
        result = { slotIndex: landing.index, kind: "modifier", text: landing.innerText, playerId };
      } else if (landing.innerType === "gamechanger") {
        // A built-in game-changing modifier. NOTHING attaches — the host moderates and
        // applies it via the Mechanics controls. Surface which one.
        const label = landing.modifierId
          ? GAMECHANGER_LABELS[landing.modifierId]
          : "Game-changing modifier";
        const text = landing.innerText?.trim() ? `${label} — ${landing.innerText}` : label;
        result = { slotIndex: landing.index, kind: "gamechanger", text, playerId };
      } else {
        // Prompt → one-off, host-judged.
        result = { slotIndex: landing.index, kind: "prompt", text: landing.innerText, playerId };
      }
    } else if (this.gameEndArmed) {
      // spent + Game End armed: the exposed core ends the game.
      this.phase = "gameover";
      result = { slotIndex: landing.index, kind: "end", text: "GAME END", playerId };
    } else {
      // spent but Game End not armed. Unreachable in normal play — when Game End is off
      // the draw pool excludes spent positions — but kept as a defensive fallback so a
      // landing is always resolved. Treated as a dud.
      this.phase = "revealed";
      result = { slotIndex: landing.index, kind: "prompt", text: "Already used — spin again", playerId };
    }

    // If this spin spent the LAST fresh/ruleTaken position, auto-arm Game End so the
    // host UI + subsequent spins reflect the forced state.
    this.autoArmIfAllSpent();

    // Compute the animation rotation. The wheel must (a) always spin FORWARD by several
    // whole turns and (b) come to rest with the landing wedge under the 3 o'clock
    // pointer (pointerAngle 90), matching the stage. We derive the absolute resting
    // angle for this index, then step forward from the current rotation to the next
    // occurrence of that angle plus a fixed number of full turns — so consecutive spins
    // visibly advance to DIFFERENT positions instead of collapsing onto the same spot.
    const n = this.slots.length;
    const wedge = 360 / n;
    // Resting angle in [0, 360): where the wheel must end up (mod 360) for this index.
    const restingMod = (((90 - (landing.index + 0.5) * wedge) % 360) + 360) % 360;
    const currentMod = ((this.targetRotation % 360) + 360) % 360;
    // Forward distance (>0) from the current angle to the target resting angle.
    let forward = restingMod - currentMod;
    if (forward <= 0) forward += 360;
    const TURNS = 5;
    this.targetRotation = this.targetRotation + TURNS * 360 + forward;
    this.spinNonce += 1;
    this.result = result;
    const who = spinner.kind === "host" ? this.hostName : "A player";
    const outcome =
      result.kind === "end" ? "GAME END" :
      result.kind === "rule" ? `took rule "${result.text}"` :
      result.kind === "modifier" ? `got modifier "${result.text}"` :
      result.kind === "gamechanger" ? `hit ${result.text} — host to apply` :
      `prompt "${result.text}"`;
    this.log("spin", `${who} spun → ${outcome}`);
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
    this.syncTurnOrder(players);
    const slots: RouletteSlot[] = this.slots.map((s) => {
      // The wheel segment peels with the onion lifecycle:
      //   fresh     -> the RULE (teal)
      //   ruleTaken -> the INNER layer: prompt (terracotta) / modifier (mustard)
      //   spent     -> the GAME END core (maroon)
      const innerKind: RouletteSlot["kind"] =
        s.innerType === "modifier"
          ? "modifier"
          : s.innerType === "gamechanger"
            ? "gamechanger"
            : "prompt";
      const kind: RouletteSlot["kind"] =
        s.state === "fresh" ? "rule" : s.state === "ruleTaken" ? innerKind : "end";

      const innerLabel =
        s.innerType === "gamechanger"
          ? (s.modifierId ? GAMECHANGER_LABELS[s.modifierId] : "Modifier")
          : s.innerText;
      const label =
        s.state === "fresh" ? s.rule : s.state === "ruleTaken" ? innerLabel : "GAME END";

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

    // Order player views by the turn-order ring so LEFT direction reads left-to-right.
    const byId = new Map(players.map((p) => [p.id, p]));
    const ordered = [
      ...this.mech.turnOrder.map((id) => byId.get(id)).filter((p): p is Player => !!p),
      ...players.filter((p) => !this.mech.turnOrder.includes(p.id)),
    ];
    const playerViews: RoulettePlayerView[] = ordered.map((p) => ({
      id: p.id,
      name: p.name,
      canSpin: p.id === this.activePlayerId,
      score: p.score,
      cards: this.cardsFor(p.id),
    }));

    const golden: GoldenRuleView = {
      text: this.mech.goldenRule?.text ?? null,
      flipText: this.mech.goldenRule?.flipText,
      isFlipped: this.mech.goldenRule?.isFlipped ?? false,
    };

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
      goldenRule: golden,
      australiaActive: this.mech.australiaActive,
      hostCards: this.mech.hostCards,
      hostName: this.hostName,
      // The activity log + accusation queue are host-only details.
      events: isHost ? this.events : [],
      pendingAccusations: isHost ? this.pendingAccusations : [],
      // The delegated task is public (card texts aren't secret); the assigned player's
      // phone acts on it, the host sees its status.
      delegatedTask: this.delegatedTaskView(players),
    };
  }
}
