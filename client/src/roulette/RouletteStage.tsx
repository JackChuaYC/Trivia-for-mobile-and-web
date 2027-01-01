import { useEffect, useMemo, useRef, useState } from "react";
import type { RouletteSlot, RoulettePlayerView, RouletteResult } from "@jackpardy/shared";
import "./roulette.css";
import { RouletteWheel, rotationForIndex, type WheelSegment } from "./RouletteWheel.js";

/**
 * RuLEEtte STAGE (projector/big-screen) — presentational.
 *
 * This renders the Game Changer-homage stage from PROPS only; it decides nothing.
 * The live board (`BoardDisplay`) feeds it from the server snapshot (`RouletteView`);
 * the standalone `/roulette-stage` route feeds it demo data via `RouletteStageDemo`.
 *
 * Spin integrity (per wheel-and-motion.md): the SERVER picks the landing slot and the
 * resting rotation; every client animates the wheel to that same `rotation`. This
 * component just applies the rotation it's told and shows the result text.
 */

// The stage wheel is clipped on the left with its pointer at 3 o'clock (90deg).
// Must match RouletteMode.spin() on the server (pointerAngle 90).
const POINTER_ANGLE = 90;

export type StagePhase = "ready" | "spinning" | "revealed" | "gameover";

/** A contestant as the stage renders it (name + cards + active/turn). */
export interface StagePlayer {
  id: string;
  name: string;
  active: boolean;
  /** Running score, shown on the nameplate. Omitted (e.g. demo) → no score pill. */
  score?: number;
  cards: { id?: string; text: string; kind: "rule" | "prompt" | "modifier"; isFlipped?: boolean; isHostRule?: boolean }[];
}

export interface RouletteStageProps {
  segments: WheelSegment[];
  /** Total rotation to apply to the wheel (incl. whole turns). */
  rotation: number;
  phase: StagePhase;
  /** Result headline for the center plaque (null → show the empty prompt). */
  resultLabel: string | null;
  players: StagePlayer[];
  reducedMotion?: boolean;
  /** Optional spin control rendered in the center column (host/demo). */
  action?: React.ReactNode;
  /** The session-wide Golden Rule banner (null text → hidden). */
  goldenRule?: { text: string | null; isFlipped: boolean };
  /** Show the persistent Australia indicator. */
  australiaActive?: boolean;
  /** The host as a card-holder: a nameplate rendered AFTER all players, with no score. */
  host?: {
    name: string;
    cards: { id?: string; text: string; kind: "rule" | "prompt" | "modifier"; isFlipped?: boolean; isHostRule?: boolean }[];
  };
  /**
   * When provided (player phone), shows an "Accuse" button on each nameplate the viewer
   * may accuse: every player except `accuseSelfId`, and the host if `hostAccusable`.
   * The callback receives the holder id ("host" for the host seat).
   */
  onAccuse?: (holderId: string) => void;
  accuseSelfId?: string | null;
  hostAccusable?: boolean;
}

/** Map a live RouletteSlot's kind to its wheel segment color + ink. */
function segmentColors(kind: RouletteSlot["kind"]): { color: string; ink: string } {
  switch (kind) {
    case "end":
      return { color: "#7e2a3b", ink: "#fff3dc" }; // deep maroon
    case "prompt":
      return { color: "#d94b38", ink: "#fff3dc" }; // terracotta
    case "modifier":
      return { color: "#ffcb52", ink: "#2a1a14" }; // mustard
    case "gamechanger":
      return { color: "#8e5bb5", ink: "#fff3dc" }; // purple — a game-changing modifier
    case "rule":
    default:
      return { color: "#4fa0b8", ink: "#2a1a14" }; // teal
  }
}

/** Build wheel segments from live slots (label = short rule / GAME END). */
export function segmentsFromSlots(slots: RouletteSlot[]): WheelSegment[] {
  return slots.map((s) => {
    const { color, ink } = segmentColors(s.kind);
    return { id: s.positionId ?? `end-${s.index}`, label: s.label, color, ink };
  });
}

/** Headline text for the center plaque from a live result. */
export function resultHeadline(result: RouletteResult | null): string | null {
  if (!result) return null;
  if (result.kind === "end") return "GAME END";
  return result.text;
}

/** Map live player views to stage players (active = whose turn it is). */
export function stagePlayersFromView(players: RoulettePlayerView[]): StagePlayer[] {
  return players.map((p) => ({
    id: p.id,
    name: p.name,
    active: p.canSpin,
    score: p.score,
    cards: p.cards.map((c) => ({ id: c.id, text: c.text, kind: c.kind, isFlipped: c.isFlipped, isHostRule: c.isHostRule })),
  }));
}

export function RouletteStage({
  segments,
  rotation,
  phase,
  resultLabel,
  players,
  reducedMotion = false,
  action,
  goldenRule,
  australiaActive = false,
  host,
  onAccuse,
  accuseSelfId,
  hostAccusable = false,
}: RouletteStageProps) {
  return (
    <div className="roulette-theme">
      <div className="roulette-stage">
        {/* Header: title across the top + Golden Rule banner + Australia indicator */}
        <div className="roulette-stage-header">
          <div className="roulette-title-wrap">
            <h1 className="roulette-title">RuLEEtte</h1>
          </div>
          {australiaActive && (
            <div className="roulette-australia" aria-label="Australia mode active">🇦🇺 AUSTRALIA</div>
          )}
        </div>
        {goldenRule?.text && (
          <div className="roulette-golden" role="note">
            <span className="roulette-golden-tag">Golden Rule</span>
            <span className="roulette-golden-text">
              {goldenRule.text}{goldenRule.isFlipped && <span title="flipped"> ⇅</span>}
            </span>
          </div>
        )}

        {/* Live region for the result (polite; single stable node). */}
        <p aria-live="polite" style={{ position: "absolute", left: -9999 }}>
          {phase === "revealed" && resultLabel ? `Result: ${resultLabel}` : ""}
          {phase === "gameover" ? "Game over" : ""}
        </p>

        {/* 3-column stage row: WHEEL (left, clipped) | PROMPT (center) | PLAYERS (right) */}
        <div className="roulette-stage-row">
          {/* Left: wheel clipped off the left edge, 3 o'clock pointer */}
          <div className="roulette-wheel-area">
            <div className="roulette-wheel-holder">
              <RouletteWheel segments={segments} rotation={rotation} reducedMotion={reducedMotion} />
              <div className="roulette-hub" aria-hidden="true">RL</div>
            </div>
            <div className="roulette-pointer" aria-hidden="true" />
          </div>

          {/* Center: current prompt / result + optional spin control */}
          <div className="roulette-center">
            <span className="roulette-prompt-label">
              {phase === "gameover"
                ? "Game over"
                : phase === "revealed"
                  ? "Result"
                  : phase === "spinning"
                    ? "Spinning…"
                    : "Current prompt"}
            </span>
            {(phase === "revealed" || phase === "gameover") && resultLabel ? (
              <div className="roulette-result">{resultLabel}</div>
            ) : (
              <div className="roulette-prompt-empty">
                {phase === "spinning" ? "…" : "Spin the wheel to begin"}
              </div>
            )}
            {action}
          </div>

          {/* Right: contestants stacked vertically */}
          <div className="roulette-contestants">
            {players.length === 0 && (
              <div className="roulette-nameplate">
                <div className="np-head">
                  <span className="roulette-name">No players yet</span>
                </div>
              </div>
            )}
            {players.map((p) => (
              <div key={p.id} className={`roulette-nameplate ${p.active ? "active" : ""}`}>
                <div className="np-head">
                  <span className="roulette-avatar" aria-hidden="true" />
                  <span className="roulette-name">{p.name}</span>
                  {p.score !== undefined && (
                    <span className="roulette-score">{p.score}</span>
                  )}
                  {onAccuse && p.id !== accuseSelfId && (
                    <button
                      type="button"
                      className="roulette-accuse-btn"
                      onClick={() => onAccuse(p.id)}
                    >
                      Accuse
                    </button>
                  )}
                </div>
                <div className="roulette-cards">
                  {p.cards.length === 0 && <span className="roulette-card">No rules yet</span>}
                  {p.cards.map((c, i) => (
                    <span key={c.id ?? i} className={`roulette-card ${c.kind} ${c.isFlipped ? "flipped" : ""} ${c.isHostRule ? "host-rule" : ""}`}>
                      {c.text}{c.isFlipped && <span aria-hidden="true"> ⇅</span>}
                    </span>
                  ))}
                </div>
              </div>
            ))}

            {/* The host's nameplate — always LAST, below all players. No score (the
                host doesn't earn points). Styled as a host seat. */}
            {host && (
              <div className="roulette-nameplate host">
                <div className="np-head">
                  <span className="roulette-avatar" aria-hidden="true" />
                  <span className="roulette-name">{host.name}</span>
                  <span className="roulette-host-tag">HOST</span>
                  {onAccuse && hostAccusable && (
                    <button
                      type="button"
                      className="roulette-accuse-btn"
                      onClick={() => onAccuse("host")}
                    >
                      Accuse
                    </button>
                  )}
                </div>
                <div className="roulette-cards">
                  {host.cards.length === 0 && <span className="roulette-card">No rules yet</span>}
                  {host.cards.map((c, i) => (
                    <span
                      key={c.id ?? i}
                      className={`roulette-card ${c.kind} ${c.isFlipped ? "flipped" : ""} ${c.isHostRule ? "host-rule" : ""}`}
                    >
                      {c.text}{c.isFlipped && <span aria-hidden="true"> ⇅</span>}
                    </span>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Standalone demo (route /roulette-stage): a local, self-contained preview of the
// theme + wheel motion with PLACEHOLDER data. The spin here is LOCAL only — in real
// play the server decides the landing and every client animates to it.
// ---------------------------------------------------------------------------

const DEMO_SEGMENTS: WheelSegment[] = [
  { id: "s1", label: "Rule", color: "#ffcb52", ink: "#2a1a14" },
  { id: "s2", label: "Prompt", color: "#d94b38", ink: "#fff3dc" },
  { id: "s3", label: "Modifier", color: "#f58a45", ink: "#2a1a14" },
  { id: "s4", label: "Rule", color: "#4fa0b8", ink: "#2a1a14" },
  { id: "s5", label: "Prompt", color: "#f7e0b0", ink: "#2a1a14" },
  { id: "s6", label: "Modifier", color: "#ffcb52", ink: "#2a1a14" },
  { id: "s7", label: "Rule", color: "#f58a45", ink: "#2a1a14" },
  { id: "s8", label: "GAME END", color: "#7e2a3b", ink: "#fff3dc" },
];

const DEMO_PLAYERS: StagePlayer[] = [
  { id: "h", name: "Host", active: false, cards: [{ text: "The Host", kind: "rule" }] },
  { id: "p1", name: "Ava", active: true, cards: [{ text: "Speak in rhyme", kind: "rule" }, { text: "Loudly", kind: "modifier" }] },
  { id: "p2", name: "Ben", active: false, cards: [{ text: "No names", kind: "rule" }] },
  { id: "p3", name: "Cleo", active: false, cards: [] },
];

export function RouletteStageDemo() {
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  const [rotation, setRotation] = useState(0);
  const [phase, setPhase] = useState<StagePhase>("ready");
  const [resultIndex, setResultIndex] = useState<number | null>(null);
  const spinSeq = useRef(0);

  const n = DEMO_SEGMENTS.length;

  function demoSpin() {
    if (phase === "spinning") return;
    const index = Math.floor(Math.random() * n);
    const turns = reduced ? 0 : 5;
    const resting = rotationForIndex(index, n, POINTER_ANGLE);
    const base = Math.ceil(rotation / 360) * 360;
    const target = base + turns * 360 + resting;

    setResultIndex(index);
    setPhase("spinning");
    setRotation(target);

    const settleMs = reduced ? 20 : 4300;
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
    <RouletteStage
      segments={DEMO_SEGMENTS}
      rotation={rotation}
      phase={phase}
      resultLabel={resultLabel}
      players={DEMO_PLAYERS}
      reducedMotion={!!reduced}
      action={
        <button
          type="button"
          className="roulette-action"
          onClick={demoSpin}
          disabled={phase === "spinning"}
        >
          {phase === "spinning" ? "SPINNING…" : "SPIN (demo)"}
        </button>
      }
    />
  );
}

// Must match the wheel's CSS transition duration (`transition: transform 4s`) plus a
// small settle margin, so the result/cards reveal exactly when the wheel stops.
const SPIN_SETTLE_MS = 4300;

/**
 * Live RuLEEtte stage driven by the server snapshot's RouletteView.
 *
 * The server is authoritative, but the VISIBLE state (segment peel, cards, result
 * plaque) must only change AFTER the wheel finishes spinning — otherwise the board
 * would reveal the outcome while the wheel is still turning. So we keep a `displayView`
 * that lags the incoming `view` during a spin:
 *  - A non-spin update (host unlock, card transfer, arm toggle) applies immediately.
 *  - A spin (bumped `spinNonce`) animates the wheel to the new `targetRotation` right
 *    away, but the rest of the display (slots/players/result) swaps in only once the
 *    spin settles (SPIN_SETTLE_MS, or instantly under reduced motion).
 *  - On first mount / reconnect we snap to the authoritative state with no replay.
 */
export function LiveRouletteStage({
  view,
  action,
  onAccuse,
  accuseSelfId,
  hostAccusable,
}: {
  view: import("@jackpardy/shared").RouletteView;
  /** Optional control rendered in the center column (e.g. the player's SPIN button). */
  action?: React.ReactNode;
  /** Player phone: accuse a holder (shows an Accuse button per eligible nameplate). */
  onAccuse?: (holderId: string) => void;
  accuseSelfId?: string | null;
  hostAccusable?: boolean;
}) {
  const reduced =
    typeof window !== "undefined" &&
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  // The view whose slots/players/result we actually render (lags `view` during a spin).
  const [displayView, setDisplayView] = useState(view);
  // The wheel rotation we apply (updates immediately on a spin so it can animate).
  const [rotation, setRotation] = useState(view.targetRotation);
  // While true, the wheel is mid-spin and the display is held at the pre-spin state.
  const [spinning, setSpinning] = useState(false);

  const lastNonce = useRef(view.spinNonce);
  const mounted = useRef(false);
  const settleTimer = useRef<number | null>(null);
  // Always hold the freshest view so the settle timer reveals the latest state, even
  // if other updates arrived mid-spin.
  const latestView = useRef(view);
  latestView.current = view;

  useEffect(() => {
    if (!mounted.current) {
      // First render: snap to the authoritative state, no animation replay.
      mounted.current = true;
      lastNonce.current = view.spinNonce;
      setDisplayView(view);
      setRotation(view.targetRotation);
      return;
    }

    if (view.spinNonce !== lastNonce.current) {
      // A fresh spin: animate the wheel now, but hold the display until it settles.
      lastNonce.current = view.spinNonce;
      setRotation(view.targetRotation);
      if (reduced) {
        // Reduced motion: no long spin — reveal the outcome at once.
        setDisplayView(view);
        setSpinning(false);
      } else {
        setSpinning(true);
        if (settleTimer.current) window.clearTimeout(settleTimer.current);
        settleTimer.current = window.setTimeout(() => {
          setDisplayView(latestView.current);
          setSpinning(false);
          settleTimer.current = null;
        }, SPIN_SETTLE_MS);
      }
    } else if (!spinning) {
      // Non-spin update (unlock / transfer / arm) while the wheel is at rest: apply now.
      setDisplayView(view);
    }
    // While a spin is in flight we hold the display; the settle timer then reveals the
    // freshest state via latestView.
  }, [view, reduced, spinning]);

  useEffect(() => {
    return () => {
      if (settleTimer.current) window.clearTimeout(settleTimer.current);
    };
  }, []);

  const segments = useMemo(() => segmentsFromSlots(displayView.slots), [displayView.slots]);
  const players = useMemo(() => stagePlayersFromView(displayView.players), [displayView.players]);
  // During a spin, show "spinning"; otherwise the held display's phase.
  const phase: StagePhase = spinning ? "spinning" : displayView.phase;
  const resultLabel = spinning ? null : resultHeadline(displayView.result);

  return (
    <RouletteStage
      segments={segments}
      rotation={rotation}
      phase={phase}
      resultLabel={resultLabel}
      players={players}
      reducedMotion={!!reduced}
      action={action}
      goldenRule={displayView.goldenRule}
      australiaActive={displayView.australiaActive}
      onAccuse={onAccuse}
      accuseSelfId={accuseSelfId}
      hostAccusable={hostAccusable}
      host={{
        name: displayView.hostName,
        cards: displayView.hostCards.map((c) => ({
          id: c.id,
          text: c.text,
          kind: c.kind,
          isFlipped: c.isFlipped,
          isHostRule: c.isHostRule,
        })),
      }}
    />
  );
}

/** True while the live stage should treat itself as mid-spin (for gating a SPIN button). */
export function isSpinningView(view: import("@jackpardy/shared").RouletteView): boolean {
  return view.phase === "spinning";
}
