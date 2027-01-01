import { useMemo, useRef, useState } from "react";
import "./roulette.css";
import { RouletteWheel, rotationForIndex, type WheelSegment } from "./RouletteWheel.js";

/**
 * RuLEEtte STAGE (projector/big-screen) — first visual build.
 *
 * This is the "main stage and wheel interface" per the gamechanger-roulette-design
 * skill: a self-contained, theme-complete preview with PLACEHOLDER data and a local
 * demo spin, so the Game Changer-homage aesthetic + wheel motion can be reviewed
 * before wiring to real server game state (that's a later build step).
 *
 * The spin here is LOCAL/demo only. In the real build the SERVER decides the landing
 * index and all clients animate to it (the component already supports that: pass a
 * server-chosen index into the same rotation math).
 */

// Category colors per steering (homage): rule=blue, prompt=pink, modifier=yellow.
// On the wheel itself we use the vivid studio palette; cards use the pastels.
// Retro 70s palette (brighter warm bands). Ink on light tiles, cream on deep ones.
const DEMO_SEGMENTS: WheelSegment[] = [
  { id: "s1", label: "Rule", color: "#ffcb52", ink: "#2a1a14" },      // mustard
  { id: "s2", label: "Prompt", color: "#d94b38", ink: "#fff3dc" },    // terracotta
  { id: "s3", label: "Modifier", color: "#f58a45", ink: "#2a1a14" },  // burnt orange
  { id: "s4", label: "Rule", color: "#4fa0b8", ink: "#2a1a14" },      // bright teal
  { id: "s5", label: "Prompt", color: "#f7e0b0", ink: "#2a1a14" },    // warm cream
  { id: "s6", label: "Modifier", color: "#ffcb52", ink: "#2a1a14" },  // mustard
  { id: "s7", label: "Rule", color: "#f58a45", ink: "#2a1a14" },      // burnt orange
  { id: "s8", label: "GAME END", color: "#7e2a3b", ink: "#fff3dc" },  // deep maroon
];

interface DemoPlayer {
  id: string;
  name: string;
  active: boolean;
  cards: { text: string; kind: "rule" | "prompt" | "modifier" }[];
}

const DEMO_PLAYERS: DemoPlayer[] = [
  { id: "h", name: "Host", active: false, cards: [{ text: "The Host", kind: "rule" }] },
  { id: "p1", name: "Ava", active: true, cards: [{ text: "Speak in rhyme", kind: "rule" }, { text: "Loudly", kind: "modifier" }] },
  { id: "p2", name: "Ben", active: false, cards: [{ text: "No names", kind: "rule" }] },
  { id: "p3", name: "Cleo", active: false, cards: [] },
];

type Phase = "ready" | "spinning" | "revealed";

// The stage wheel is clipped on the left with its pointer at 3 o'clock (90deg).
const POINTER_ANGLE = 90;

export function RouletteStage() {
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const [rotation, setRotation] = useState(0);
  const [phase, setPhase] = useState<Phase>("ready");
  const [resultIndex, setResultIndex] = useState<number | null>(null);
  const spinSeq = useRef(0);

  const n = DEMO_SEGMENTS.length;

  function demoSpin() {
    if (phase === "spinning") return; // prevent duplicate spins
    // DEMO ONLY: pick a random landing index locally. In the real build the SERVER
    // sends this index and every client animates with the same math.
    const index = Math.floor(Math.random() * n);
    const turns = reduced ? 0 : 5; // whole turns for drama
    // Pointer is at 3 o'clock (90deg) on the horizontal stage.
    const resting = rotationForIndex(index, n, POINTER_ANGLE);
    // Add whole turns on top of current base so it always spins forward.
    const base = Math.ceil(rotation / 360) * 360;
    const target = base + turns * 360 + resting;

    setResultIndex(index);
    setPhase("spinning");
    setRotation(target);

    const settleMs = reduced ? 20 : 4300; // matches CSS transition (+ settle)
    const seq = ++spinSeq.current;
    window.setTimeout(() => {
      if (spinSeq.current === seq) setPhase("revealed");
    }, settleMs);
  }

  const resultLabel = useMemo(
    () => (resultIndex !== null ? DEMO_SEGMENTS[resultIndex].label : null),
    [resultIndex]
  );

  return (
    <div className="roulette-theme">
      <div className="roulette-stage">
        {/* Header: title across the top */}
        <div className="roulette-stage-header">
          <div className="roulette-title-wrap">
            <h1 className="roulette-title">RuLEEtte</h1>
          </div>
        </div>

        {/* Live region for the result (polite; single stable node). */}
        <p aria-live="polite" style={{ position: "absolute", left: -9999 }}>
          {phase === "revealed" && resultLabel ? `Result: ${resultLabel}` : ""}
        </p>

        {/* 3-column stage row: WHEEL (left, clipped) | PROMPT (center) | PLAYERS (right) */}
        <div className="roulette-stage-row">
          {/* Left: wheel clipped off the left edge, 3 o'clock pointer */}
          <div className="roulette-wheel-area">
            <div className="roulette-wheel-holder">
              <RouletteWheel
                segments={DEMO_SEGMENTS}
                rotation={rotation}
                reducedMotion={!!reduced}
              />
              <div className="roulette-hub" aria-hidden="true">RL</div>
            </div>
            <div className="roulette-pointer" aria-hidden="true" />
          </div>

          {/* Center: current prompt / result + spin control */}
          <div className="roulette-center">
            <span className="roulette-prompt-label">
              {phase === "revealed" ? "Result" : phase === "spinning" ? "Spinning…" : "Current prompt"}
            </span>
            {phase === "revealed" && resultLabel ? (
              <div className="roulette-result">{resultLabel}</div>
            ) : (
              <div className="roulette-prompt-empty">
                {phase === "spinning" ? "…" : "Spin the wheel to begin"}
              </div>
            )}
            {/* Demo control — in the real build this lives on host/player per turn gating. */}
            <button
              type="button"
              className="roulette-action"
              onClick={demoSpin}
              disabled={phase === "spinning"}
            >
              {phase === "spinning" ? "SPINNING…" : "SPIN (demo)"}
            </button>
          </div>

          {/* Right: contestants stacked vertically */}
          <div className="roulette-contestants">
            {DEMO_PLAYERS.map((p) => (
              <div key={p.id} className={`roulette-nameplate ${p.active ? "active" : ""}`}>
                <div className="np-head">
                  <span className="roulette-avatar" aria-hidden="true" />
                  <span className="roulette-name">{p.name}</span>
                </div>
                <div className="roulette-cards">
                  {p.cards.length === 0 && <span className="roulette-card">No rules yet</span>}
                  {p.cards.map((c, i) => (
                    <span key={i} className={`roulette-card ${c.kind}`}>{c.text}</span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
