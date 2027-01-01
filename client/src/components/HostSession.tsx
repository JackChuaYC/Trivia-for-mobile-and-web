import { useEffect, useState } from "react";
import type { Player, Team } from "@jackpardy/shared";
import { getToken } from "../api.js";
import { useSession } from "../useSession.js";
import { HostGame } from "./HostGame.js";
import { Scoreboard } from "./Scoreboard.js";

// The active room code is persisted so a host refresh can rebind to the live session
// (same idea as the player's reconnect token, but for the host).
const HOST_ROOM_KEY = "jackpardy.hostRoom";

/**
 * Host's live session screen. Starts a session, shows the room code + QR for players
 * to join, and a roster with full host controls (assign team, adjust/set score, kick).
 */
export function HostSession() {
  const s = useSession();
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [resuming, setResuming] = useState(true); // true until we've tried to resume
  const hostToken = getToken() ?? "";

  // On mount/connect: if we have a persisted room code, try to resume that session.
  // This is what lets the host refresh without losing the live session.
  useEffect(() => {
    if (roomCode || !s.connected) return;
    const saved = localStorage.getItem(HOST_ROOM_KEY);
    if (!saved) {
      setResuming(false);
      return;
    }
    void s.resumeSession(hostToken, saved).then((res) => {
      if (res.ok) {
        setRoomCode(res.roomCode);
      } else {
        // Session is gone (closed/expired) — drop the stale code and show "Start".
        localStorage.removeItem(HOST_ROOM_KEY);
      }
      setResuming(false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.connected]);

  // If the session gets closed (by anything), forget the persisted room and reset.
  useEffect(() => {
    if (s.closedReason) {
      localStorage.removeItem(HOST_ROOM_KEY);
      setRoomCode(null);
    }
  }, [s.closedReason]);


  async function start() {
    setError(null);
    const res = await s.createSession(hostToken);
    if (res.ok) {
      localStorage.setItem(HOST_ROOM_KEY, res.roomCode);
      setRoomCode(res.roomCode);
    } else {
      setError(res.message);
    }
  }

  async function startGame() {
    const res = await s.startGame(hostToken);
    if (!res.ok) setError(res.message);
  }

  async function endSession() {
    if (!confirm("End this session for everyone?")) return;
    const res = await s.closeSession(hostToken);
    if (res.ok) {
      localStorage.removeItem(HOST_ROOM_KEY);
      setRoomCode(null);
    } else {
      setError(res.message);
    }
  }

  if (!roomCode) {
    // While a resume attempt is in flight, don't flash the "Start" screen.
    if (resuming && localStorage.getItem(HOST_ROOM_KEY)) {
      return (
        <div className="card stack">
          <h2>Live Session</h2>
          <p className="muted">Reconnecting to your session…</p>
        </div>
      );
    }
    return (
      <div className="card stack">
        <h2>Live Session</h2>
        {error && <div className="error">{error}</div>}
        <p className="muted">
          Start a session to get a room code and QR code. Players join from their phones.
        </p>
        <button className="btn" onClick={start} disabled={!s.connected}>
          {s.connected ? "Start a session" : "Connecting…"}
        </button>
      </div>
    );
  }

  const snap = s.snapshot;
  const started = snap?.started ?? false;

  return (
    <div className="stack">
      {error && <div className="error">{error}</div>}

      {/* Step 1 (pre-start): configure the boards/Final — shown FIRST, above the
          room code + players, since it's the host's first action. */}
      {!started && snap && (
        <HostGameSetup session={s} game={snap.game} />
      )}

      <div className="grid-2">
        {/* Join info */}
        <div className="card stack">
          <div className="row">
            <h2 style={{ margin: 0 }}>Room code</h2>
            <div className="spacer" />
            <span className={`pill ${started ? "live" : ""}`}>
              {started ? "● Live" : "Lobby open"}
            </span>
          </div>
          <div className="room-code-display">{roomCode}</div>
          <p className="muted" style={{ fontSize: "0.8rem" }}>
            The QR code + join instructions are on the <strong>board display</strong>
            (<code>/board?code={roomCode}</code>) for players to scan. Same network required.
          </p>
          <div className="row-wrap">
            {!started && (
              <button
                className="btn"
                onClick={startGame}
                disabled={!snap?.game}
                title={snap?.game ? "" : "Configure the boards below first"}
              >
                Start game
              </button>
            )}
            <button
              className="btn secondary"
              onClick={() => window.open(`/board?code=${roomCode}`, "_blank", "noopener")}
            >
              Open board display ↗
            </button>
            <button className="btn danger" onClick={endSession}>End session</button>
          </div>
        </div>

        {/* Roster + controls.
            For a LIVE RuLEEtte game the scoring/turn/card controls live in the
            "RuLEEtte — run controls" panel below; this roster is kept as the player
            list + Kick (away from the gameplay controls, to avoid a misclick). For
            Jackpardy it keeps the full roster. */}
        {(() => {
          const liveRoulette = started && snap?.game?.mode === "roulette";
          return (
            <div className="card stack">
              <h2>Players ({snap?.players.length ?? 0})</h2>
              {started && snap?.game?.mode !== "roulette" && (
                <p className="muted" style={{ fontSize: "0.8rem" }}>
                  Game started — players can't switch teams now, but you still can below.
                </p>
              )}
              {liveRoulette && (
                <p className="muted" style={{ fontSize: "0.8rem" }}>
                  Scoring, turn and cards are in the RuLEEtte run-controls below. Kick a
                  player from here.
                </p>
              )}
              <Roster
                players={snap?.players ?? []}
                teams={snap?.teams ?? []}
                hideTeams={snap?.game?.mode === "roulette"}
                kickOnly={!!liveRoulette}
                onAssign={(pid, tid) => s.assignTeam(hostToken, pid, tid)}
                onAdjust={(pid, delta) => s.adjustScore(hostToken, pid, delta)}
                onSet={(pid, score) => s.setScore(hostToken, pid, score)}
                onKick={(pid) => s.kick(hostToken, pid)}
              />
            </div>
          );
        })()}
      </div>

      {/* Game over: the final scoreboard with a player/team toggle. */}
      {started && snap && snap.gameOver && (
        <HostScoreboard session={s} snap={snap} hostToken={hostToken} />
      )}

      {/* Live gameplay (host-only): grid -> clue + judging, rounds, Final. */}
      {started && snap && !snap.gameOver && (
        <HostGame
          session={s}
          game={snap.game}
          buzzer={snap.buzzer}
          players={snap.players}
        />
      )}
    </div>
  );
}

/** Pre-start: shows the mode picker until configured, then a 'ready' summary. */
function HostGameSetup({
  session,
  game,
}: {
  session: ReturnType<typeof useSession>;
  game: import("@jackpardy/shared").JackpardyView | import("@jackpardy/shared").RouletteView | null;
}) {
  if (!game) {
    return <HostGame session={session} game={null} buzzer={{ phase: "idle", winnerId: null, order: [], lockedOut: [] }} players={[]} />;
  }
  // RuLEEtte was chosen: it's live immediately (no board to preview). The controls
  // appear below once the session starts; here just note it's ready.
  if (game.mode === "roulette") {
    return (
      <div className="card stack">
        <h2 style={{ margin: 0 }}>RuLEEtte ready</h2>
        <p className="muted">
          The wheel is loaded ({game.slots.length} positions). Press “Start game” above
          when players are in, then unlock a player to spin. Game End is the innermost
          layer of each onion — reachable once a position is used up and you arm it.
        </p>
      </div>
    );
  }
  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>Game ready</h2>
        <span className="pill">{game.totalRounds} round{game.totalRounds > 1 ? "s" : ""}</span>
        {game.final && <span className="pill">+ Final</span>}
      </div>
      <p className="muted">Round 1: <strong>{game.boardName}</strong>. Press “Start game” above when players are in.</p>
    </div>
  );
}

/** Game-over scoreboard for the host, with a player/team toggle mirrored on the board. */
function HostScoreboard({
  session,
  snap,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  snap: import("@jackpardy/shared").SessionSnapshot;
  hostToken: string;
}) {
  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>Final scores</h2>
        <div className="spacer" />
        <div className="tabs" style={{ marginBottom: 0 }}>
          <button
            className={`tab ${snap.scoreboard === "player" ? "active" : ""}`}
            onClick={() => session.setScoreboard(hostToken, "player")}
          >
            Players
          </button>
          <button
            className={`tab ${snap.scoreboard === "team" ? "active" : ""}`}
            onClick={() => session.setScoreboard(hostToken, "team")}
          >
            Teams
          </button>
        </div>
      </div>
      <Scoreboard players={snap.players} teams={snap.teams} mode={snap.scoreboard} />
    </div>
  );
}

function Roster({
  players,
  teams,
  hideTeams = false,
  kickOnly = false,
  onAssign,
  onAdjust,
  onSet,
  onKick,
}: {
  players: Player[];
  teams: Team[];
  /** RuLEEtte is solo-only — hide the team assignment control. */
  hideTeams?: boolean;
  /** Show only the player list + Kick (score/team/± controls live elsewhere, e.g. the
   *  RuLEEtte run-controls panel). */
  kickOnly?: boolean;
  onAssign: (playerId: string, teamId: string | null) => void;
  onAdjust: (playerId: string, delta: number) => void;
  onSet: (playerId: string, score: number) => void;
  onKick: (playerId: string) => void;
}) {
  if (players.length === 0) return <p className="muted">No players yet.</p>;

  // Kick is destructive — always confirm (guards against a misclick in either mode).
  function confirmKick(p: Player) {
    if (confirm(`Remove ${p.name} from the game? This can't be undone.`)) onKick(p.id);
  }

  return (
    <div className="stack">
      {players.map((p) => (
        <div key={p.id} className="list-item">
          <div className="row-wrap">
            <span className={`status-dot ${p.connected ? "on" : "off"}`} />
            <span style={{ fontWeight: 600 }}>{p.name}</span>
            <span className="pill gold">{p.score} pts</span>
            <div className="spacer" />
            <button className="btn danger small" onClick={() => confirmKick(p)}>Kick</button>
          </div>
          {!kickOnly && (
            <div className="row-wrap" style={{ marginTop: 6 }}>
              {!hideTeams && (
                <>
                  <label style={{ margin: 0 }}>Team</label>
                  <select
                    value={p.teamId ?? ""}
                    onChange={(e) => onAssign(p.id, e.target.value || null)}
                    style={{ width: "auto" }}
                  >
                    <option value="">Solo</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>{t.name}</option>
                    ))}
                  </select>
                </>
              )}
              <button className="btn secondary small" onClick={() => onAdjust(p.id, 100)}>+100</button>
              <button className="btn secondary small" onClick={() => onAdjust(p.id, -100)}>-100</button>
              <button
                className="btn secondary small"
                onClick={() => {
                  const v = prompt(`Set ${p.name}'s score to:`, String(p.score));
                  if (v !== null && !Number.isNaN(Number(v))) onSet(p.id, Number(v));
                }}
              >
                Set…
              </button>
            </div>
          )}
        </div>
      ))}
    </div>
  );
}
