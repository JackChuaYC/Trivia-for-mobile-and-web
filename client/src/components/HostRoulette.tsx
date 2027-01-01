import { useState } from "react";
import type { Player, RouletteView } from "@jackpardy/shared";
import { useSession } from "../useSession.js";

/**
 * Host's RuLEEtte control panel (run controls). The wheel + cards live on the board
 * display; this is production-only UI: unlock one player to spin, lock all, arm the
 * Game End possibility, and (host adjudication) transfer a rule card between players.
 *
 * Scoring stays on the existing roster controls (±100 / Set…) in HostSession — the
 * host awards/deducts points manually, per the design.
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

  async function unlock(playerId: string | null) {
    setError(null);
    const res = await session.rouletteUnlock(hostToken, playerId);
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

      {gameOver ? (
        <p className="muted">
          The wheel landed on <strong>Game End</strong>. End the game from the roster
          controls (or award final points), then show the scoreboard.
        </p>
      ) : (
        <>
          {/* Turn gating: unlock exactly one player, or lock all. */}
          <div className="stack">
            <div className="row">
              <strong>Whose turn to spin</strong>
              <div className="spacer" />
              <button
                className="btn secondary small"
                onClick={() => unlock(null)}
                disabled={activeId === null}
              >
                Lock all
              </button>
            </div>
            {players.length === 0 && <p className="muted">No players have joined yet.</p>}
            {players.map((p) => {
              const isActive = p.id === activeId;
              return (
                <div key={p.id} className="row-wrap">
                  <span className={`status-dot ${p.connected ? "on" : "off"}`} />
                  <span style={{ flex: 1, fontWeight: isActive ? 700 : 400 }}>
                    {p.name}
                    {isActive && <span className="muted"> — their turn</span>}
                  </span>
                  <button
                    className={`btn small ${isActive ? "" : "secondary"}`}
                    onClick={() => unlock(p.id)}
                    disabled={isActive}
                  >
                    {isActive ? "Unlocked" : "Unlock to spin"}
                  </button>
                </div>
              );
            })}
          </div>

          {/* Game End arm toggle. */}
          <div className="row-wrap" style={{ alignItems: "center" }}>
            <label style={{ margin: 0 }}>
              <input
                type="checkbox"
                checked={armed}
                onChange={toggleArm}
                disabled={allSpent}
              />{" "}
              Allow Game End
            </label>
            <span className="muted" style={{ fontSize: "0.8rem" }}>
              {allSpent
                ? "Every position is used up — Game End is armed automatically (can't be turned off)."
                : armed
                  ? "Landing on a used-up position (its Game End core) will end the game."
                  : "The game can't end yet. Turn on once some positions are used up so the wheel can land on their Game End core."}
            </span>
          </div>
        </>
      )}

      <TransferRule session={session} game={game} players={players} hostToken={hostToken} />

      <p className="muted" style={{ fontSize: "0.8rem" }}>
        The wheel + everyone's cards are on the <strong>board display</strong>. Award or
        deduct points with the roster controls above.
      </p>
    </div>
  );
}

/** Host adjudication: move a rule/modifier card from one player to another. */
function TransferRule({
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
  const [from, setFrom] = useState<string>("");
  const [cardId, setCardId] = useState<string>("");
  const [to, setTo] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const fromView = game.players.find((p) => p.id === from) ?? null;
  const fromCards = fromView?.cards ?? [];

  async function transfer() {
    setError(null);
    setOk(null);
    if (!from || !cardId || !to) { setError("Pick a card, and who it goes to."); return; }
    if (from === to) { setError("Pick two different players."); return; }
    const res = await session.rouletteTransferCard(hostToken, from, to, cardId);
    if (res.ok) { setOk("Card transferred ✓"); setCardId(""); }
    else setError(res.message);
  }

  return (
    <details>
      <summary className="muted" style={{ cursor: "pointer" }}>Transfer a card</summary>
      <div className="stack" style={{ marginTop: 8 }}>
        {error && <div className="error">{error}</div>}
        {ok && <p className="muted">{ok}</p>}
        <div className="row-wrap">
          <label style={{ margin: 0 }}>From</label>
          <select value={from} onChange={(e) => { setFrom(e.target.value); setCardId(""); }}>
            <option value="">Select…</option>
            {players.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </div>
        {from && (
          <div className="row-wrap">
            <label style={{ margin: 0 }}>Card</label>
            <select value={cardId} onChange={(e) => setCardId(e.target.value)}>
              <option value="">Select…</option>
              {fromCards.map((c) => (
                <option key={c.id} value={c.id}>[{c.kind}] {c.text}</option>
              ))}
            </select>
            {fromCards.length === 0 && <span className="muted">No cards on that player.</span>}
          </div>
        )}
        <div className="row-wrap">
          <label style={{ margin: 0 }}>To</label>
          <select value={to} onChange={(e) => setTo(e.target.value)}>
            <option value="">Select…</option>
            {players.filter((p) => p.id !== from).map((p) => (
              <option key={p.id} value={p.id}>{p.name}</option>
            ))}
          </select>
        </div>
        <button className="btn small" onClick={transfer} disabled={!from || !cardId || !to}>
          Transfer
        </button>
      </div>
    </details>
  );
}
