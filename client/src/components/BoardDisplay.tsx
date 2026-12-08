import { useEffect, useState } from "react";
import type { Player } from "@jackpardy/shared";
import { useSession } from "../useSession.js";

/**
 * Read-only big-screen (projector/TV) display. Joins a session as a passive observer
 * by room code and renders PUBLIC state only — scores/leaderboard and buzz results.
 * NEVER shows answers or host controls. The board grid + active clue arrive in Phase 5.
 */
export function BoardDisplay({ roomCode }: { roomCode?: string }) {
  const s = useSession();
  const [error, setError] = useState<string | null>(null);
  const [joined, setJoined] = useState(false);
  const [code, setCode] = useState(roomCode ?? "");

  // Once connected and we have a code, attach as a board observer.
  useEffect(() => {
    if (joined || !s.connected || !roomCode) return;
    void s.joinBoard(roomCode.toUpperCase()).then((res) => {
      if (res.ok) setJoined(true);
      else setError(res.message);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.connected, roomCode]);

  // No code in the URL: prompt for one (host types it when opening the TV screen).
  if (!roomCode) {
    return (
      <div className="center">
        <form
          className="card stack"
          style={{ maxWidth: 360 }}
          onSubmit={(e) => {
            e.preventDefault();
            window.location.href = `/board?code=${code.toUpperCase()}`;
          }}
        >
          <h1>Board Display</h1>
          {error && <div className="error">{error}</div>}
          <div>
            <label htmlFor="board-code">Room code</label>
            <input
              id="board-code"
              className="code-input"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              maxLength={4}
              placeholder="ABCD"
            />
          </div>
          <button className="btn" type="submit" disabled={!code}>Open board</button>
        </form>
      </div>
    );
  }

  const snap = s.snapshot;

  if (s.closedReason) {
    return (
      <div className="center"><div className="card"><h2>Session ended</h2>
        <p className="muted">{s.closedReason}</p></div></div>
    );
  }
  if (!snap) {
    return (
      <div className="center">
        <div className="card stack" style={{ alignItems: "center" }}>
          {error ? <div className="error">{error}</div> : <p className="muted">Connecting to {roomCode}…</p>}
        </div>
      </div>
    );
  }

  // Leaderboard: individuals sorted high-to-low; team totals derived (sum of members).
  const byScore = [...snap.players].sort((a, b) => b.score - a.score);
  const teamTotals = snap.teams
    .map((t) => ({
      name: t.name,
      total: snap.players.filter((p) => p.teamId === t.id).reduce((s2, p) => s2 + p.score, 0),
    }))
    .sort((a, b) => b.total - a.total);

  const winnerName = snap.buzzer.winnerId
    ? snap.players.find((p) => p.id === snap.buzzer.winnerId)?.name ?? null
    : null;

  return (
    <div className="container stack">
      <header className="row">
        <h1 style={{ margin: 0 }}>Jackpardy</h1>
        <div className="spacer" />
        <span className="room-code-display" style={{ fontSize: "1.8rem" }}>{snap.roomCode}</span>
      </header>

      {/* Buzz banner — the big-screen moment */}
      {snap.buzzer.phase === "armed" && (
        <div className="card" style={{ textAlign: "center" }}>
          <h2 style={{ margin: 0, color: "var(--gold)" }}>Buzzers are LIVE</h2>
        </div>
      )}
      {snap.buzzer.phase === "locked" && winnerName && (
        <div className="card score-card" style={{ textAlign: "center" }}>
          <span className="score-big" style={{ fontSize: "clamp(2rem, 8vw, 4rem)" }}>
            {winnerName} buzzed first!
          </span>
        </div>
      )}

      <div className="grid-2">
        <div className="card stack">
          <h2>Players</h2>
          {byScore.map((p: Player) => (
            <div key={p.id} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
              <span className={`status-dot ${p.connected ? "on" : "off"}`} />
              <span style={{ flex: 1 }}>{p.name}</span>
              <span className="pill gold">{p.score}</span>
            </div>
          ))}
        </div>
        <div className="card stack">
          <h2>Teams</h2>
          {teamTotals.length === 0 && <p className="muted">No teams.</p>}
          {teamTotals.map((t) => (
            <div key={t.name} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
              <span style={{ flex: 1 }}>{t.name}</span>
              <span className="pill gold">{t.total}</span>
            </div>
          ))}
        </div>
      </div>

      <p className="muted" style={{ textAlign: "center" }}>
        The game board appears here in the next update.
      </p>
    </div>
  );
}
