import { describe, it, expect } from "vitest";
import type { Player, RoulettePosition } from "@jackpardy/shared";
import { RouletteMode } from "./RouletteMode.js";

function pos(id: string, rule: string): RoulettePosition {
  return { id, rule, innerType: "prompt", innerText: "t", order: 0, createdAt: "", updatedAt: "" };
}
function gamechangerPos(id: string, rule: string): RoulettePosition {
  return { id, rule, innerType: "gamechanger", innerText: "", modifierId: "flip", order: 0, createdAt: "", updatedAt: "" };
}
const players: Player[] = [
  { id: "a", name: "Ana", teamId: null, score: 0, connected: true },
  { id: "b", name: "Ben", teamId: null, score: 0, connected: true },
];

/**
 * Give player `pid` a rule card by spinning for them; returns the NEWEST card id.
 * A shared wheel can land on a non-rule inner (a prompt attaches nothing), so spin
 * until the player's card count grows.
 */
function giveRule(mode: RouletteMode, pid: string): string {
  mode.view({ isHost: true }, players); // sync turn order
  const before = mode.view({ isHost: true }, players).players.find((p) => p.id === pid)!.cards.length;
  for (let i = 0; i < 50; i++) {
    mode.unlock(pid);
    mode.spin(pid);
    const cards = mode.view({ isHost: true }, players).players.find((p) => p.id === pid)!.cards;
    if (cards.length > before) return cards[cards.length - 1].id;
  }
  throw new Error(`giveRule: player ${pid} never gained a card`);
}

describe("accusations", () => {
  it("queues a player accusation and surfaces it to the host only", () => {
    const mode = new RouletteMode([pos("p1", "No swearing")]);
    const ruleId = giveRule(mode, "b"); // Ben holds a rule

    const res = mode.submitAccusation({ id: "a", name: "Ana" }, { id: "b", name: "Ben" }, ruleId);
    expect(res.ok).toBe(true);

    const hostView = mode.view({ isHost: true }, players);
    expect(hostView.pendingAccusations).toHaveLength(1);
    expect(hostView.pendingAccusations[0]).toMatchObject({
      accuserName: "Ana",
      accusedName: "Ben",
      ruleText: "No swearing",
    });
    // Players/board don't see the queue.
    const playerView = mode.view({ isHost: false }, players);
    expect(playerView.pendingAccusations).toEqual([]);
  });

  it("rejects self-accusation and a rule not on the accused", () => {
    const mode = new RouletteMode([pos("p1", "R")]);
    mode.view({ isHost: true }, players);
    expect(mode.submitAccusation({ id: "a", name: "Ana" }, { id: "a", name: "Ana" }, "x").ok).toBe(false);
    expect(mode.submitAccusation({ id: "a", name: "Ana" }, { id: "b", name: "Ben" }, "ghost").ok).toBe(false);
  });

  it("valid → accuser +1 & accused -1; false → accuser -1 only; queue clears", () => {
    const mode = new RouletteMode(
      Array.from({ length: 8 }, (_, i) => pos(`p${i}`, `No names ${i}`))
    );
    const ruleId = giveRule(mode, "b");
    mode.submitAccusation({ id: "a", name: "Ana" }, { id: "b", name: "Ben" }, ruleId);
    const acc = mode.view({ isHost: true }, players).pendingAccusations[0];

    const valid = mode.resolveAccusation(acc.id, true);
    expect(valid).toMatchObject({
      ok: true,
      accuserId: "a",
      accusedId: "b",
      accuserDelta: 1,
      accusedDelta: -1,
    });
    expect(mode.view({ isHost: true }, players).pendingAccusations).toHaveLength(0);

    // A second accusation resolved false → accuser -1, accused unaffected.
    const ruleId2 = giveRule(mode, "b");
    mode.submitAccusation({ id: "a", name: "Ana" }, { id: "b", name: "Ben" }, ruleId2);
    const acc2 = mode.view({ isHost: true }, players).pendingAccusations[0];
    const falseRes = mode.resolveAccusation(acc2.id, false);
    expect(falseRes).toMatchObject({ ok: true, accuserId: "a", accuserDelta: -1, accusedDelta: 0 });
  });

  it("delegated SWAP: host assigns, assigned player's submit swaps the chosen cards", () => {
    const mode = new RouletteMode([pos("p1", "R1"), pos("p2", "R2"), pos("p3", "R3"), pos("p4", "R4")]);
    const aCard = giveRule(mode, "a");
    const bCard = giveRule(mode, "b");
    const findCard = (pid: string, id: string) =>
      mode.view({ isHost: true }, players).players.find((p) => p.id === pid)!.cards.find((c) => c.id === id);
    const aText = findCard("a", aCard)!.text;
    const bText = findCard("b", bCard)!.text;

    expect(mode.assignTask("swap", "a", "b").ok).toBe(true);
    // One task at a time.
    expect(mode.assignTask("give", "a", "b").ok).toBe(false);

    const task = mode.view({ isHost: true }, players).delegatedTask!;
    expect(task.kind).toBe("swap");
    expect(task.assignedPlayerId).toBe("a");
    expect(task.otherCards?.map((c) => c.id)).toContain(bCard);

    // Wrong player can't complete it.
    expect(mode.submitTask("b", aCard, bCard).ok).toBe(false);
    // Assigned player swaps their card for b's.
    expect(mode.submitTask("a", aCard, bCard).ok).toBe(true);

    const v = mode.view({ isHost: true }, players);
    expect(v.delegatedTask).toBeNull();
    // a's chosen card text is now on b, and b's is now on a.
    expect(v.players.find((p) => p.id === "a")!.cards.map((c) => c.text)).toContain(bText);
    expect(v.players.find((p) => p.id === "b")!.cards.map((c) => c.text)).toContain(aText);
  });

  it("delegated GIVE: assigned player's card moves to the other holder", () => {
    const mode = new RouletteMode([pos("p1", "Gift")]);
    const aCard = giveRule(mode, "a");
    mode.assignTask("give", "a", "b");
    expect(mode.submitTask("a", aCard).ok).toBe(true);
    const v = mode.view({ isHost: true }, players);
    expect(v.players.find((p) => p.id === "a")!.cards).toHaveLength(0);
    expect(v.players.find((p) => p.id === "b")!.cards.map((c) => c.text)).toContain("Gift");
  });

  it("delegated FLIP: assigned player flips their own rule (no other needed)", () => {
    const mode = new RouletteMode([{ id: "p1", rule: "Polite", flipText: "Rude", innerType: "prompt", innerText: "t", order: 0, createdAt: "", updatedAt: "" }]);
    const aCard = giveRule(mode, "a");
    mode.assignTask("flip", "a");
    expect(mode.submitTask("a", aCard).ok).toBe(true);
    const card = mode.view({ isHost: true }, players).players.find((p) => p.id === "a")!.cards[0];
    expect(card.text).toBe("Rude");
    expect(card.isFlipped).toBe(true);
  });

  it("can accuse the host seat (no score change on the host)", () => {
    const mode = new RouletteMode([pos("p1", "A rule")]);
    mode.view({ isHost: true }, players);
    // Host starts with "Host the show"; cite it.
    const hostCardId = mode.view({ isHost: true }, players).hostCards[0].id;
    const res = mode.submitAccusation({ id: "a", name: "Ana" }, { id: "host", name: "Host" }, hostCardId);
    expect(res.ok).toBe(true);
    const acc = mode.view({ isHost: true }, players).pendingAccusations[0];
    const resolved = mode.resolveAccusation(acc.id, true);
    expect(resolved).toMatchObject({ ok: true, accuserId: "a", accusedId: "host", accuserDelta: 1, accusedDelta: -1 });
  });

  it("a game-changer inner attaches NO card and surfaces the modifier for the host", () => {
    const mode = new RouletteMode([gamechangerPos("p1", "A rule")]);
    mode.view({ isHost: true }, players);
    mode.unlock("a");
    mode.spin("a"); // 1st landing: Ana takes the rule
    const afterRule = mode.view({ isHost: true }, players).players.find((p) => p.id === "a")!;
    expect(afterRule.cards).toHaveLength(1);
    mode.unlock("a");
    mode.spin("a"); // 2nd landing: the game-changer inner triggers
    const v = mode.view({ isHost: true }, players);
    // No new card attached (still just the rule from the 1st landing).
    expect(v.players.find((p) => p.id === "a")!.cards).toHaveLength(1);
    // The result surfaces the modifier for the host to apply.
    expect(v.result?.kind).toBe("gamechanger");
    expect(v.result?.text).toContain("FLIP");
  });

  it("logs the resolved accusation in the host event log", () => {
    const mode = new RouletteMode([pos("p1", "Speak slowly")]);
    const ruleId = giveRule(mode, "b");
    mode.submitAccusation({ id: "a", name: "Ana" }, { id: "b", name: "Ben" }, ruleId);
    const acc = mode.view({ isHost: true }, players).pendingAccusations[0];
    mode.resolveAccusation(acc.id, true);
    const events = mode.view({ isHost: true }, players).events;
    expect(events.some((e) => e.kind === "accusation" && e.text.includes("VALID"))).toBe(true);
  });
});
