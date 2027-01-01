import { useState } from "react";
import type { Player, RouletteView, RouletteCard } from "@jackpardy/shared";
import { useSession } from "../useSession.js";

/**
 * Host's RuLEEtte control panel — the single place for ALL run controls.
 *
 * Per contestant: score (+1 / -1 / Set…), turn unlock, kick, and a live read-out of
 * the rule/modifier cards they hold (styled like the /board nameplates). Below that:
 * the Game End toggle and a button-driven card-transfer flow.
 *
 * Points in RuLEEtte are ±1 (the host adjudicates rule breaks); "Set…" stays for
 * corrections. The wheel itself + public card display live on the board.
 */
export function HostRoulette({
  session,
  game,
  players,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  players: Player[];
  hostToken: string;
}) {
  const [error, setError] = useState<string | null>(null);

  const activeId = game.activePlayerId;
  const gameOver = game.phase === "gameover";
  const armed = !!game.gameEndArmed;
  // Once every position is spent, Game End is auto-armed and can't be turned off.
  const allSpent = game.slots.length > 0 && game.slots.every((s) => s.state === "spent");

  // Cards live on the RouletteView (per-player); index by id for the roster read-out.
  const cardsById = new Map(game.players.map((p) => [p.id, p.cards]));

  async function unlock(playerId: string | null) {
    setError(null);
    const res = await session.rouletteUnlock(hostToken, playerId);
    if (!res.ok) setError(res.message);
  }
  async function adjust(playerId: string, delta: number) {
    setError(null);
    const res = await session.adjustScore(hostToken, playerId, delta);
    if (!res.ok) setError(res.message);
  }
  async function setExact(p: Player) {
    const v = prompt(`Set ${p.name}'s score to:`, String(p.score));
    if (v === null || Number.isNaN(Number(v))) return;
    setError(null);
    const res = await session.setScore(hostToken, p.id, Number(v));
    if (!res.ok) setError(res.message);
  }
  async function kick(p: Player) {
    if (!confirm(`Remove ${p.name} from the game?`)) return;
    setError(null);
    const res = await session.kick(hostToken, p.id);
    if (!res.ok) setError(res.message);
  }
  async function toggleArm() {
    setError(null);
    const res = await session.rouletteArmGameEnd(hostToken, !armed);
    if (!res.ok) setError(res.message);
  }

  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>RuLEEtte — run controls</h2>
        <div className="spacer" />
        <span className={`pill ${gameOver ? "" : "live"}`}>
          {gameOver ? "Game over" : `Phase: ${game.phase}`}
        </span>
      </div>
      {error && <div className="error">{error}</div>}

      {gameOver && (
        <p className="muted">
          The wheel landed on <strong>Game End</strong>. Award any final points below,
          then end the game to show the scoreboard.
        </p>
      )}

      {/* Turn gating header: lock all. */}
      {!gameOver && (
        <div className="row">
          <strong>Contestants</strong>
          <div className="spacer" />
          <button
            className="btn secondary small"
            onClick={() => unlock(null)}
            disabled={activeId === null}
          >
            Lock all
          </button>
        </div>
      )}

      {players.length === 0 && <p className="muted">No players have joined yet.</p>}

      {/* One consolidated control block per contestant. */}
      <div className="stack">
        {players.map((p) => {
          const isActive = p.id === activeId;
          const cards = cardsById.get(p.id) ?? [];
          return (
            <div
              key={p.id}
              className="list-item"
              style={isActive ? { outline: "2px solid var(--gold)", borderRadius: "var(--radius)" } : undefined}
            >
              {/* Row 1: identity + score + spin unlock */}
              <div className="row-wrap" style={{ alignItems: "center" }}>
                <span className={`status-dot ${p.connected ? "on" : "off"}`} />
                <span style={{ fontWeight: 600 }}>{p.name}</span>
                {isActive && <span className="pill live">their turn</span>}
                <span className="pill gold">{p.score} pts</span>
                <div className="spacer" />
                {!gameOver && (
                  <button
                    className={`btn small ${isActive ? "" : "secondary"}`}
                    onClick={() => unlock(p.id)}
                    disabled={isActive}
                  >
                    {isActive ? "Unlocked" : "Unlock to spin"}
                  </button>
                )}
              </div>

              {/* Row 2: scoring (+1 / -1 / Set…) + kick */}
              <div className="row-wrap" style={{ marginTop: 6 }}>
                <button className="btn small" onClick={() => adjust(p.id, 1)}>+1</button>
                <button className="btn danger small" onClick={() => adjust(p.id, -1)}>-1</button>
                <button className="btn secondary small" onClick={() => setExact(p)}>Set…</button>
                <div className="spacer" />
                <button className="btn danger small" onClick={() => kick(p)}>Kick</button>
              </div>

              {/* Row 3: live rule/modifier cards, styled like /board. */}
              <div className="roulette-theme" style={{ marginTop: 6 }}>
                <div className="roulette-cards">
                  {cards.length === 0 ? (
                    <span className="roulette-card" style={{ opacity: 0.7 }}>No rules yet</span>
                  ) : (
                    cards.map((c) => (
                      <span key={c.id} className={`roulette-card ${c.kind}`}>{c.text}</span>
                    ))
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Game End arm toggle. */}
      {!gameOver && (
        <div className="row-wrap" style={{ alignItems: "center" }}>
          <label style={{ margin: 0 }}>
            <input type="checkbox" checked={armed} onChange={toggleArm} disabled={allSpent} /> Allow Game End
          </label>
          <span className="muted" style={{ fontSize: "0.8rem" }}>
            {allSpent
              ? "Every position is used up — Game End is armed automatically (can't be turned off)."
              : armed
                ? "Landing on a used-up position (its Game End core) will end the game."
                : "The game can't end yet. Turn on once some positions are used up so the wheel can land on their Game End core."}
          </span>
        </div>
      )}

      <TransferRule session={session} players={players} cardsById={cardsById} hostToken={hostToken} />
    </div>
  );
}

/**
 * Host adjudication: move a card between players, all via BUTTONS.
 * Flow: pick the FROM player → pick one of their cards → pick the TO player → confirm.
 */
function TransferRule({
  session,
  players,
  cardsById,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  players: Player[];
  cardsById: Map<string, RouletteCard[]>;
  hostToken: string;
}) {
  const [from, setFrom] = useState<string | null>(null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [to, setTo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const fromCards = from ? cardsById.get(from) ?? [] : [];
  const fromName = players.find((p) => p.id === from)?.name ?? "";
  const toName = players.find((p) => p.id === to)?.name ?? "";
  const selectedCard = fromCards.find((c) => c.id === cardId) ?? null;

  function reset() {
    setFrom(null);
    setCardId(null);
    setTo(null);
  }
  function pickFrom(id: string) {
    setOk(null);
    setError(null);
    setFrom(id);
    setCardId(null); // card list changes with the owner
    if (to === id) setTo(null); // can't transfer to the same player
  }
  async function confirm() {
    if (!from || !cardId || !to) return;
    setError(null);
    setOk(null);
    const res = await session.rouletteTransferCard(hostToken, from, to, cardId);
    if (res.ok) {
      setOk(`Moved “${selectedCard?.text ?? "card"}” from ${fromName} to ${toName}.`);
      reset();
    } else {
      setError(res.message);
    }
  }

  return (
    <details>
      <summary className="muted" style={{ cursor: "pointer" }}>Transfer a card</summary>
      <div className="stack" style={{ marginTop: 8 }}>
        {error && <div className="error">{error}</div>}
        {ok && <p className="muted">{ok}</p>}

        {/* Step 1: FROM player (buttons) */}
        <div className="stack" style={{ gap: 4 }}>
          <label style={{ margin: 0 }}>1. Take a card from</label>
          <div className="row-wrap">
            {players.map((p) => (
              <button
                key={p.id}
                className={`btn small ${from === p.id ? "" : "secondary"}`}
                onClick={() => pickFrom(p.id)}
              >
                {p.name} ({(cardsById.get(p.id) ?? []).length})
              </button>
            ))}
          </div>
        </div>

        {/* Step 2: which card (buttons) */}
        {from && (
          <div className="stack" style={{ gap: 4 }}>
            <label style={{ margin: 0 }}>2. Which card</label>
            {fromCards.length === 0 ? (
              <span className="muted">{fromName} has no cards.</span>
            ) : (
              <div className="roulette-theme">
                <div className="roulette-cards">
                  {fromCards.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      className={`roulette-card ${c.kind}`}
                      style={{
                        cursor: "pointer",
                        outline: cardId === c.id ? "3px solid var(--r-ink)" : "none",
                        outlineOffset: 2,
                      }}
                      onClick={() => { setCardId(c.id); setOk(null); setError(null); }}
                      aria-pressed={cardId === c.id}
                    >
                      {c.text}
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Step 3: TO player (buttons, excluding the source) */}
        {from && cardId && (
          <div className="stack" style={{ gap: 4 }}>
            <label style={{ margin: 0 }}>3. Give it to</label>
            <div className="row-wrap">
              {players.filter((p) => p.id !== from).map((p) => (
                <button
                  key={p.id}
                  className={`btn small ${to === p.id ? "" : "secondary"}`}
                  onClick={() => { setTo(p.id); setOk(null); setError(null); }}
                >
                  {p.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Step 4: confirm */}
        <div className="row-wrap">
          <button className="btn small" onClick={confirm} disabled={!from || !cardId || !to}>
            {from && cardId && to
              ? `Confirm: move “${selectedCard?.text ?? ""}” to ${toName}`
              : "Confirm transfer"}
          </button>
          {(from || cardId || to) && (
            <button className="btn secondary small" onClick={reset}>Clear</button>
          )}
        </div>
      </div>
    </details>
  );
}
