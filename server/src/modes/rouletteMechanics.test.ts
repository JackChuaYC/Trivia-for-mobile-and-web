import { describe, it, expect } from "vitest";
import type { RouletteCard } from "@jackpardy/shared";
import {
  type MechanicsState,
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

/** Build a fresh state with three players (a, b, c) in ring order. */
function freshState(): MechanicsState {
  return {
    cards: new Map<string, RouletteCard[]>([
      ["a", []],
      ["b", []],
      ["c", []],
    ]),
    hostCards: [],
    goldenRule: null,
    australiaActive: false,
    turnOrder: ["a", "b", "c"],
  };
}

const textsOf = (cards: RouletteCard[]) => cards.map((c) => c.text);

describe("giveCard", () => {
  it("moves a card between players", () => {
    const s = freshState();
    const card = makeCard("Speak in rhyme", "rule");
    s.cards.get("a")!.push(card);
    const r = giveCard(s, { kind: "player", id: "a" }, { kind: "player", id: "b" }, card.id);
    expect(r.ok).toBe(true);
    expect(textsOf(s.cards.get("a")!)).toEqual([]);
    expect(textsOf(s.cards.get("b")!)).toEqual(["Speak in rhyme"]);
  });

  it("gives to the host seat", () => {
    const s = freshState();
    const card = makeCard("Host the show", "rule", { isHostRule: true });
    s.cards.get("a")!.push(card);
    giveCard(s, { kind: "player", id: "a" }, { kind: "host" }, card.id);
    expect(textsOf(s.hostCards)).toEqual(["Host the show"]);
  });

  it("gives into an empty golden slot", () => {
    const s = freshState();
    const card = makeCard("Play nice", "rule");
    s.cards.get("a")!.push(card);
    giveCard(s, { kind: "player", id: "a" }, { kind: "golden" }, card.id);
    expect(s.goldenRule?.text).toBe("Play nice");
  });

  it("returns the displaced golden card to the source when the slot was occupied", () => {
    const s = freshState();
    s.goldenRule = makeCard("Old board rule", "rule");
    const card = makeCard("New board rule", "rule");
    s.cards.get("a")!.push(card);
    giveCard(s, { kind: "player", id: "a" }, { kind: "golden" }, card.id);
    expect(s.goldenRule?.text).toBe("New board rule");
    expect(textsOf(s.cards.get("a")!)).toEqual(["Old board rule"]);
  });

  it("rejects same-holder and missing card", () => {
    const s = freshState();
    expect(giveCard(s, { kind: "player", id: "a" }, { kind: "player", id: "a" }, "x").ok).toBe(false);
    expect(giveCard(s, { kind: "player", id: "a" }, { kind: "player", id: "b" }, "nope").ok).toBe(false);
  });
});

describe("applySwap", () => {
  it("swaps one card each between two players", () => {
    const s = freshState();
    const ca = makeCard("A-rule", "rule");
    const cb = makeCard("B-rule", "rule");
    s.cards.get("a")!.push(ca);
    s.cards.get("b")!.push(cb);
    const r = applySwap(s, { kind: "player", id: "a" }, ca.id, { kind: "player", id: "b" }, cb.id);
    expect(r.ok).toBe(true);
    expect(textsOf(s.cards.get("a")!)).toEqual(["B-rule"]);
    expect(textsOf(s.cards.get("b")!)).toEqual(["A-rule"]);
  });

  it("swaps a player's card with the golden rule", () => {
    const s = freshState();
    s.goldenRule = makeCard("Play nice", "rule");
    const c = makeCard("Sexily", "rule");
    s.cards.get("a")!.push(c);
    applySwap(s, { kind: "player", id: "a" }, c.id, { kind: "golden" }, s.goldenRule.id);
    expect(s.goldenRule?.text).toBe("Sexily");
    expect(textsOf(s.cards.get("a")!)).toEqual(["Play nice"]);
  });

  it("rolls back if the second card is missing", () => {
    const s = freshState();
    const ca = makeCard("A-rule", "rule");
    s.cards.get("a")!.push(ca);
    const r = applySwap(s, { kind: "player", id: "a" }, ca.id, { kind: "player", id: "b" }, "missing");
    expect(r.ok).toBe(false);
    expect(textsOf(s.cards.get("a")!)).toEqual(["A-rule"]); // unchanged
  });
});

describe("applyClone", () => {
  it("duplicates a card onto another player with a new id", () => {
    const s = freshState();
    const c = makeCard("Clone me", "modifier");
    s.cards.get("a")!.push(c);
    const r = applyClone(s, { kind: "player", id: "a" }, c.id, { kind: "player", id: "b" });
    expect(r.ok).toBe(true);
    expect(textsOf(s.cards.get("a")!)).toEqual(["Clone me"]);
    expect(textsOf(s.cards.get("b")!)).toEqual(["Clone me"]);
    expect(s.cards.get("b")![0].id).not.toBe(c.id);
  });
});

describe("applyFlip", () => {
  it("toggles a rule's text to its flip and back", () => {
    const s = freshState();
    const c = makeCard("Without showing teeth", "rule", { flipText: "Always showing teeth" });
    s.cards.get("a")!.push(c);
    applyFlip(s, { kind: "player", id: "a" }, c.id);
    expect(s.cards.get("a")![0].text).toBe("Always showing teeth");
    expect(s.cards.get("a")![0].isFlipped).toBe(true);
    applyFlip(s, { kind: "player", id: "a" }, c.id);
    expect(s.cards.get("a")![0].text).toBe("Without showing teeth");
    expect(s.cards.get("a")![0].isFlipped).toBe(false);
  });

  it("flips the flag even with no flip text (text unchanged)", () => {
    const s = freshState();
    const c = makeCard("No flip text", "rule");
    s.cards.get("a")!.push(c);
    applyFlip(s, { kind: "player", id: "a" }, c.id);
    expect(s.cards.get("a")![0].isFlipped).toBe(true);
    expect(s.cards.get("a")![0].text).toBe("No flip text");
  });
});

describe("applyLeft (simple player ring)", () => {
  it("passes one chosen card from each player to the player on their left", () => {
    const s = freshState();
    const ca = makeCard("from-A", "rule");
    const cb = makeCard("from-B", "rule");
    const cc = makeCard("from-C", "rule");
    s.cards.get("a")!.push(ca);
    s.cards.get("b")!.push(cb);
    s.cards.get("c")!.push(cc);
    // a->b, b->c, c->a
    const r = applyLeft(s, { a: ca.id, b: cb.id, c: cc.id });
    expect(r.ok).toBe(true);
    expect(textsOf(s.cards.get("b")!)).toEqual(["from-A"]);
    expect(textsOf(s.cards.get("c")!)).toEqual(["from-B"]);
    expect(textsOf(s.cards.get("a")!)).toEqual(["from-C"]);
  });

  it("a received card is not re-passed in the same rotation", () => {
    // Only A passes; B passes nothing. B should end with A's card, not pass it on.
    const s = freshState();
    const ca = makeCard("from-A", "rule");
    s.cards.get("a")!.push(ca);
    applyLeft(s, { a: ca.id, b: null, c: null });
    expect(textsOf(s.cards.get("b")!)).toEqual(["from-A"]);
    expect(textsOf(s.cards.get("a")!)).toEqual([]);
    expect(textsOf(s.cards.get("c")!)).toEqual([]);
  });

  it("does not rotate the host or golden rule", () => {
    const s = freshState();
    s.hostCards.push(makeCard("host rule", "rule"));
    s.goldenRule = makeCard("golden", "rule");
    const ca = makeCard("from-A", "rule");
    s.cards.get("a")!.push(ca);
    applyLeft(s, { a: ca.id, b: null, c: null });
    expect(textsOf(s.hostCards)).toEqual(["host rule"]);
    expect(s.goldenRule?.text).toBe("golden");
  });
});

describe("applyAustralia", () => {
  it("flips every in-play rule and sets the accent flag", () => {
    const s = freshState();
    s.cards.get("a")!.push(makeCard("Politely", "rule", { flipText: "Rudely" }));
    s.hostCards.push(makeCard("Calm", "rule", { flipText: "Chaotic" }));
    s.goldenRule = makeCard("Play nice", "rule", { flipText: "Play mean" });
    const r = applyAustralia(s);
    expect(r.ok).toBe(true);
    expect(s.australiaActive).toBe(true);
    expect(s.cards.get("a")![0].text).toBe("Rudely");
    expect(s.hostCards[0].text).toBe("Chaotic");
    expect(s.goldenRule?.text).toBe("Play mean");
  });

  it("is idempotent — re-running does not flip back", () => {
    const s = freshState();
    s.cards.get("a")!.push(makeCard("Politely", "rule", { flipText: "Rudely" }));
    applyAustralia(s);
    const second = applyAustralia(s);
    expect(second.ok).toBe(true);
    expect(s.australiaActive).toBe(true);
    expect(s.cards.get("a")![0].text).toBe("Rudely"); // still flipped, not reverted
    expect(s.cards.get("a")![0].isFlipped).toBe(true);
  });

  it("flips cards added AFTER australia when re-applied", () => {
    const s = freshState();
    applyAustralia(s);
    s.cards.get("b")!.push(makeCard("New rule", "rule", { flipText: "Wen elur" }));
    applyAustralia(s);
    expect(s.cards.get("b")![0].text).toBe("Wen elur");
  });
});

describe("applyFreakyFriday", () => {
  it("swaps two players' entire rule sets, preserving ids and flip state", () => {
    const s = freshState();
    const a1 = makeCard("A1", "rule");
    const a2 = makeCard("A2", "rule", { flipText: "A2-flip" });
    a2.isFlipped = true;
    a2.text = "A2-flip";
    const b1 = makeCard("B1", "rule");
    s.cards.get("a")!.push(a1, a2);
    s.cards.get("b")!.push(b1);
    const r = applyFreakyFriday(s, "a", "b");
    expect(r.ok).toBe(true);
    expect(textsOf(s.cards.get("a")!)).toEqual(["B1"]);
    expect(s.cards.get("b")!.map((c) => c.id)).toEqual([a1.id, a2.id]);
    expect(s.cards.get("b")![1].isFlipped).toBe(true); // flip state preserved
  });

  it("rejects swapping a player with themselves", () => {
    const s = freshState();
    expect(applyFreakyFriday(s, "a", "a").ok).toBe(false);
  });
});

describe("shredCard", () => {
  it("permanently removes a card", () => {
    const s = freshState();
    const c = makeCard("Doomed", "rule");
    s.cards.get("a")!.push(c);
    const r = shredCard(s, { kind: "player", id: "a" }, c.id);
    expect(r.ok).toBe(true);
    expect(textsOf(s.cards.get("a")!)).toEqual([]);
  });

  it("errors when the card is absent", () => {
    const s = freshState();
    expect(shredCard(s, { kind: "player", id: "a" }, "ghost").ok).toBe(false);
  });
});
