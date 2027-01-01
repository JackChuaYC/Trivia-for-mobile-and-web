/**
 * RuLEEtte mechanics — PURE, testable reducers for rules, the Golden Rule, and the
 * six game-changing modifiers (LEFT, CLONE, FLIP, SWAP, AUSTRALIA, FREAKY_FRIDAY),
 * plus give/shred helpers.
 *
 * Design choices (agreed with the product owner):
 *  - Mechanics only. No seeded show content; the host authors all rule/flip text.
 *  - Host-TRIGGERED: these functions are invoked by explicit host actions; the engine
 *    never auto-detects rule breaks.
 *  - A "holder" of cards is a player, the HOST seat, or the GOLDEN RULE slot. Cards can
 *    be given/swapped/cloned between any of them. The Golden Rule slot holds 0 or 1 card.
 *  - LEFT is the simple (player-only) ring; it does not rotate the host or golden rule.
 *  - AUSTRALIA is modeled purely as a mass FLIP + a persistent accent flag — there is no
 *    separate "reverse" card.
 *
 * Everything here mutates the passed-in state object in place (and returns an outcome),
 * which keeps the calling class thin and the logic trivially unit-testable.
 */
import crypto from "node:crypto";
import type { RouletteCard, RouletteHolder } from "@jackpardy/shared";

/** A card-holder reference (player by id; host + golden rule are singletons). */
export type HolderRef = RouletteHolder;

/** The mutable mechanics state the reducers operate on. */
export interface MechanicsState {
  /** cards per playerId. */
  cards: Map<string, RouletteCard[]>;
  /** the host's own cards. */
  hostCards: RouletteCard[];
  /** the single Golden Rule card, or null. */
  goldenRule: RouletteCard | null;
  /** persistent AUSTRALIA accent flag. */
  australiaActive: boolean;
  /** player turn order (ids), left-to-right; LEFT rotates along this. */
  turnOrder: string[];
}

export interface Outcome {
  ok: boolean;
  message?: string;
}

const ok: Outcome = { ok: true };
const fail = (message: string): Outcome => ({ ok: false, message });

/** Make a fresh card. Flip text is optional; base text defaults to the display text. */
export function makeCard(
  text: string,
  kind: "rule" | "modifier",
  opts?: { flipText?: string; isHostRule?: boolean; isPhysical?: boolean }
): RouletteCard {
  return {
    id: crypto.randomUUID(),
    text,
    baseText: text,
    kind,
    flipText: opts?.flipText,
    isFlipped: false,
    isHostRule: opts?.isHostRule,
    isPhysical: opts?.isPhysical,
  };
}

/** Get the mutable card list for a holder (creating a player's list on demand). */
function holderCards(state: MechanicsState, ref: HolderRef): RouletteCard[] {
  if (ref.kind === "host") return state.hostCards;
  if (ref.kind === "golden") return state.goldenRule ? [state.goldenRule] : [];
  let list = state.cards.get(ref.id);
  if (!list) {
    list = [];
    state.cards.set(ref.id, list);
  }
  return list;
}

/** Remove a card by id from a holder; returns it (and mutates the golden slot). */
function takeCard(state: MechanicsState, ref: HolderRef, cardId: string): RouletteCard | null {
  if (ref.kind === "golden") {
    if (state.goldenRule && state.goldenRule.id === cardId) {
      const c = state.goldenRule;
      state.goldenRule = null;
      return c;
    }
    return null;
  }
  const list = holderCards(state, ref);
  const idx = list.findIndex((c) => c.id === cardId);
  if (idx === -1) return null;
  return list.splice(idx, 1)[0];
}

/** Put a card onto a holder. The golden slot holds only one; a replaced card is returned. */
function putCard(state: MechanicsState, ref: HolderRef, card: RouletteCard): RouletteCard | null {
  if (ref.kind === "golden") {
    const displaced = state.goldenRule;
    state.goldenRule = card;
    return displaced;
  }
  holderCards(state, ref).push(card);
  return null;
}

function holderExists(state: MechanicsState, ref: HolderRef): boolean {
  if (ref.kind === "player") return state.cards.has(ref.id) || state.turnOrder.includes(ref.id);
  return true; // host + golden always exist as seats
}

function sameHolder(a: HolderRef, b: HolderRef): boolean {
  if (a.kind !== b.kind) return false;
  if (a.kind === "player" && b.kind === "player") return a.id === b.id;
  return true;
}

/** Flip a single card's text in place (idempotent toward a target state if `to` given). */
function flipCard(card: RouletteCard, to?: boolean): void {
  const target = to === undefined ? !card.isFlipped : to;
  if (target === (card.isFlipped ?? false)) return;
  // Only rules carry flip text; a card without flipText still toggles its flag but its
  // displayed text is unchanged (nothing to invert).
  if (card.flipText !== undefined) {
    const base = card.baseText ?? card.text;
    card.text = target ? card.flipText : base;
  }
  card.isFlipped = target;
}

// ---------------------------------------------------------------------------
// Reducers
// ---------------------------------------------------------------------------

/**
 * GIVE — move one card from one holder to another. Covers player↔player, and the host
 * / golden-rule seats as either end. If the destination is the golden slot and it was
 * occupied, the displaced card goes back to the source holder (a swap-in effect).
 */
export function giveCard(state: MechanicsState, from: HolderRef, to: HolderRef, cardId: string): Outcome {
  if (sameHolder(from, to)) return fail("Pick two different holders.");
  if (!holderExists(state, from) || !holderExists(state, to)) return fail("Holder not found.");
  const card = takeCard(state, from, cardId);
  if (!card) return fail("Card not found on that holder.");
  const displaced = putCard(state, to, card);
  if (displaced) putCard(state, from, displaced); // golden slot was occupied → return it
  return ok;
}

/**
 * SWAP — exchange one specific card from holder A with one specific card from holder B.
 * Works with the host seat and the golden-rule slot as endpoints.
 */
export function applySwap(
  state: MechanicsState,
  a: HolderRef,
  aCardId: string,
  b: HolderRef,
  bCardId: string
): Outcome {
  if (sameHolder(a, b)) return fail("Pick two different holders.");
  const cardA = takeCard(state, a, aCardId);
  if (!cardA) return fail("First card not found.");
  const cardB = takeCard(state, b, bCardId);
  if (!cardB) {
    putCard(state, a, cardA); // roll back
    return fail("Second card not found.");
  }
  putCard(state, a, cardB);
  putCard(state, b, cardA);
  return ok;
}

/** CLONE — duplicate a holder's card (new id) onto a target holder. */
export function applyClone(
  state: MechanicsState,
  source: HolderRef,
  cardId: string,
  target: HolderRef
): Outcome {
  const list =
    source.kind === "golden"
      ? state.goldenRule && state.goldenRule.id === cardId
        ? [state.goldenRule]
        : []
      : holderCards(state, source);
  const original = list.find((c) => c.id === cardId);
  if (!original) return fail("Card to clone not found.");
  const copy: RouletteCard = { ...original, id: crypto.randomUUID() };
  const displaced = putCard(state, target, copy);
  if (displaced && target.kind === "golden") {
    // Cloning onto an occupied golden slot: keep the clone, drop nothing silently —
    // push the displaced rule back to wherever the clone's source was (best effort).
    putCard(state, source, displaced);
  }
  return ok;
}

/** FLIP — invert a single card's text (toggle). */
export function applyFlip(state: MechanicsState, holder: HolderRef, cardId: string): Outcome {
  const card =
    holder.kind === "golden"
      ? state.goldenRule && state.goldenRule.id === cardId
        ? state.goldenRule
        : null
      : holderCards(state, holder).find((c) => c.id === cardId) ?? null;
  if (!card) return fail("Card to flip not found.");
  flipCard(card);
  return ok;
}

/**
 * LEFT (simple, player-only ring) — each player passes ONE chosen card to the player on
 * their left (next in turnOrder). `picks` maps playerId -> the cardId they pass; a player
 * with no pick (or no cards) passes nothing. All removals happen before all inserts so a
 * received card can't be re-passed in the same rotation.
 */
export function applyLeft(state: MechanicsState, picks: Record<string, string | null>): Outcome {
  const order = state.turnOrder.filter((id) => state.cards.has(id) || true);
  if (order.length < 2) return fail("Need at least two players for LEFT.");

  // Phase 1: pull each picked card out of its owner.
  const moving: { toId: string; card: RouletteCard }[] = [];
  for (let i = 0; i < order.length; i++) {
    const fromId = order[i];
    const cardId = picks[fromId];
    if (!cardId) continue;
    const card = takeCard(state, { kind: "player", id: fromId }, cardId);
    if (!card) return fail(`Picked card not found on player ${fromId}.`);
    const toId = order[(i + 1) % order.length];
    moving.push({ toId, card });
  }
  // Phase 2: deliver.
  for (const m of moving) putCard(state, { kind: "player", id: m.toId }, m.card);
  return ok;
}

/**
 * AUSTRALIA — flip EVERY in-play rule to its inverse (where flip text exists) and set
 * the persistent accent flag. Idempotent: re-running while already active leaves the
 * flipped state and the flag unchanged (does NOT flip back).
 */
export function applyAustralia(state: MechanicsState): Outcome {
  const already = state.australiaActive;
  state.australiaActive = true;
  // Flip everything to the flipped state (idempotent via flipCard's `to` arg).
  for (const list of state.cards.values()) for (const c of list) flipCard(c, true);
  for (const c of state.hostCards) flipCard(c, true);
  if (state.goldenRule) flipCard(state.goldenRule, true);
  return already ? { ok: true, message: "Australia was already active." } : ok;
}

/** FREAKY_FRIDAY — two players swap their ENTIRE rule sets (ids + flip states kept). */
export function applyFreakyFriday(state: MechanicsState, aId: string, bId: string): Outcome {
  if (aId === bId) return fail("Pick two different players.");
  const a = state.cards.get(aId) ?? [];
  const b = state.cards.get(bId) ?? [];
  state.cards.set(aId, b);
  state.cards.set(bId, a);
  return ok;
}

/**
 * SHRED — permanently remove a card from a holder (used by the prompt-reward shred
 * action in PR B; the pure removal lives here so it's tested alongside the rest).
 */
export function shredCard(state: MechanicsState, holder: HolderRef, cardId: string): Outcome {
  const card = takeCard(state, holder, cardId);
  if (!card) return fail("Card to shred not found.");
  return ok;
}
