import { useEffect, useState } from "react";
import { QRCodeSVG } from "qrcode.react";
import type { Player, JackpardyView } from "@jackpardy/shared";
import { useSession } from "../useSession.js";
import { Scoreboard } from "./Scoreboard.js";
import { MediaView } from "./MediaView.js";
import { LiveRouletteStage } from "../roulette/RouletteStage.js";
import { rankedPlayers, rankedTeams } from "../scoring.js";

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

  // Leaderboard rows (shared ranking logic).
  const byScore = rankedPlayers(snap.players);
  const teamTotals = rankedTeams(snap.players, snap.teams);

  const winnerName = snap.buzzer.winnerId
    ? snap.players.find((p) => p.id === snap.buzzer.winnerId)?.name ?? null
    : null;

  // Game over: the big-screen final scoreboard, mirroring the host's player/team toggle.
  // Stays up until the host ends the SESSION (ending the game doesn't close the session).
  if (snap.gameOver) {
    return (
      <div className="container stack">
        <header className="row">
          <h1 style={{ margin: 0 }}>Final Scores</h1>
          <div className="spacer" />
          <span className="pill">{snap.scoreboard === "team" ? "Teams" : "Players"}</span>
        </header>
        <div className="card">
          <Scoreboard players={snap.players} teams={snap.teams} mode={snap.scoreboard} big />
        </div>
      </div>
    );
  }

  // RuLEEtte is active: render its full-screen stage instead of the Jackpardy chrome.
  // (gameOver above already took precedence → the session scoreboard shows on game end.)
  if (snap.started && snap.game?.mode === "roulette") {
    return <LiveRouletteStage view={snap.game} />;
  }

  // Pre-start lobby: show the room code + players who've joined. The board grid only
  // appears once the host starts the game.
  if (!snap.started) {
    return (
      <div className="container stack">
        <header className="row">
          <h1 style={{ margin: 0 }}>Jackpardy</h1>
          <div className="spacer" />
          <span className="room-code-display">{snap.roomCode}</span>
        </header>
        <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
          <h2 style={{ color: "var(--gold)" }}>Waiting for the host to start…</h2>
          <div style={{ background: "white", padding: 16, borderRadius: "var(--radius)" }}>
            <QRCodeSVG value={`${window.location.origin}/?code=${snap.roomCode}`} size={220} />
          </div>
          <p className="muted">
            Scan to join, or open <strong>{window.location.host}</strong> and enter code{" "}
            <strong>{snap.roomCode}</strong>. Same network required.
          </p>
        </div>
        <div className="card stack">
          <h2>Players ({snap.players.length})</h2>
          {snap.players.length === 0 && <p className="muted">No one has joined yet.</p>}
          {snap.players.map((p) => (
            <div key={p.id} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
              <span className={`status-dot ${p.connected ? "on" : "off"}`} />
              <span style={{ flex: 1 }}>{p.name}</span>
              {p.teamId && <span className="pill">{snap.teams.find((t) => t.id === p.teamId)?.name ?? "Team"}</span>}
            </div>
          ))}
        </div>
      </div>
    );
  }

  // Past the roulette early-return above, an active game is Jackpardy. Narrow it.
  const jgame = snap.game?.mode === "jackpardy" ? snap.game : null;

  return (
    <div className="container stack">
      <header className="row">
        <h1 style={{ margin: 0 }}>Jackpardy</h1>
        {jgame && jgame.phase !== "final" && (
          <span className="pill">Round {jgame.round} / {jgame.totalRounds}</span>
        )}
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

      {/* The live game board / active clue (public — never the answer) */}
      {jgame && <BoardArea game={jgame} players={snap.players} />}

      <div className="grid-2">
        <div className="card stack">
          <h2>Players</h2>
          {byScore.map((row) => {
            const connected = snap.players.find((p) => p.id === row.key)?.connected ?? false;
            return (
              <div key={row.key} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
                <span className={`status-dot ${connected ? "on" : "off"}`} />
                <span style={{ flex: 1 }}>{row.name}</span>
                <span className="pill gold">{row.score}</span>
              </div>
            );
          })}
        </div>
        <div className="card stack">
          <h2>Teams</h2>
          {teamTotals.length === 0 && <p className="muted">No teams.</p>}
          {teamTotals.map((t) => (
            <div key={t.key} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
              <span style={{ flex: 1 }}>{t.name}</span>
              <span className="pill gold">{t.score}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The public board: grid, revealed clue, round-complete, or Final Jackpardy.
 *  The answer is never present here (server strips it from non-host snapshots). */
function BoardArea({
  game,
  players,
}: {
  game: JackpardyView;
  players: Player[];
}) {
  if (!game) return null;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "—";

  // Final Jackpardy.
  if (game.phase === "final" && game.final) {
    const f = game.final;
    return (
      <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
        <h2 style={{ color: "var(--gold)" }}>Final Jackpardy</h2>
        <span className="pill gold">{f.category}</span>
        {f.phase === "wager" && <p className="muted">Players are entering their wagers…</p>}
        {f.phase !== "wager" && (
          <p style={{ fontFamily: "var(--font-display)", fontSize: "clamp(1.4rem, 4vw, 2.6rem)", margin: 0 }}>
            {f.prompt}
          </p>
        )}
        {f.phase === "reveal" && (
          <div className="stack" style={{ width: "100%" }}>
            {f.entries.map((e) => (
              <div key={e.playerId} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
                <strong style={{ flex: 1 }}>{nameOf(e.playerId)}</strong>
                <span>“{e.answer ?? "—"}”</span>
                <span className="pill gold">{e.wager ?? 0}</span>
                {e.judged && <span className="pill">✓</span>}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  // Round complete interstitial.
  if (game.phase === "roundComplete") {
    return (
      <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
        <h2>Round {game.round} complete</h2>
        <p className="muted">
          {game.hasNextRound ? "Next round coming up…" : "Final Jackpardy next…"}
        </p>
      </div>
    );
  }

  if (game.phase === "clue" && game.activeClue) {
    const c = game.activeClue;
    return (
      <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
        <div className="row-wrap" style={{ justifyContent: "center" }}>
          <strong>{c.columnLabel}</strong>
          {c.isDailyDouble && <span className="pill dd">Daily Double</span>}
        </div>
        {/* Big centered point value, Jeopardy-style */}
        <div className="clue-value">{c.value}</div>
        {c.mediaUrl && <MediaView mediaUrl={c.mediaUrl} type={c.type} />}
        {c.isDailyDouble && !c.prompt ? (
          <p style={{ fontFamily: "var(--font-display)", fontSize: "clamp(2rem, 6vw, 3.4rem)", margin: 0, color: "var(--gold)" }}>
            DAILY DOUBLE
          </p>
        ) : (
          <p style={{ fontFamily: "var(--font-display)", fontSize: "clamp(1.4rem, 4vw, 2.6rem)", margin: 0 }}>
            {c.prompt}
          </p>
        )}
      </div>
    );
  }

  // Board phase: the grid, used cells darkened.
  const rows = [...new Set(game.cells.map((c) => c.row))].sort((a, b) => a - b);
  return (
    <div className="card">
      <div className="board-scroll">
        <div
          className="board-grid"
          style={{ gridTemplateColumns: `repeat(${game.columns.length}, minmax(120px, 1fr))` }}
        >
          {game.columns.map((label, i) => (
            <div key={`h-${i}`} className="board-head">{label}</div>
          ))}
          {rows.map((row) =>
            game.columns.map((_, col) => {
              const cell = game.cells.find((cc) => cc.column === col && cc.row === row);
              if (!cell) return <div key={`${col}-${row}`} className="board-cell board-cell--display empty" />;
              return (
                <div
                  key={cell.slotId}
                  className="board-cell board-cell--display"
                  style={cell.used ? { opacity: 0.25 } : undefined}
                >
                  {!cell.used && <span className="val">{cell.value}</span>}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}
