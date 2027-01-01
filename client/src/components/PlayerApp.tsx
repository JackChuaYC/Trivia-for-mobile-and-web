import { useEffect, useState } from "react";
import type { Player, BuzzerState, Ack, FinalView, RouletteView } from "@jackpardy/shared";
import { useSession } from "../useSession.js";
import { Scoreboard } from "./Scoreboard.js";

const PLAYER_TOKEN_KEY = "jackpardy.playerToken";
const PLAYER_ROOM_KEY = "jackpardy.playerRoom";

/**
 * Player-facing app (phone). Flow: enter room code + name -> lobby. The reconnect
 * token is stored in localStorage so refreshing/reconnecting reclaims the same seat.
 */
export function PlayerApp({ initialRoom }: { initialRoom?: string }) {
  const s = useSession();
  const [joined, setJoined] = useState(false);
  const [myId, setMyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Auto-reconnect: if we have a stored token for a room, reclaim the seat on connect.
  useEffect(() => {
    if (joined || !s.connected) return;
    const token = localStorage.getItem(PLAYER_TOKEN_KEY);
    const room = localStorage.getItem(PLAYER_ROOM_KEY);
    if (token && room) {
      void s.joinSession(room, "", token).then((res) => {
        if (res.ok) {
          setMyId(res.playerId);
          setJoined(true);
        } else {
          // Stale seat (session ended). Clear and show the join form.
          localStorage.removeItem(PLAYER_TOKEN_KEY);
          localStorage.removeItem(PLAYER_ROOM_KEY);
        }
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [s.connected]);

  if (s.closedReason) {
    return (
      <div className="center">
        <div className="card stack" style={{ maxWidth: 360 }}>
          <h2>Session ended</h2>
          <p className="muted">{s.closedReason}</p>
          <button
            className="btn"
            onClick={() => {
              localStorage.removeItem(PLAYER_TOKEN_KEY);
              localStorage.removeItem(PLAYER_ROOM_KEY);
              s.clearClosed();
              setJoined(false);
              setMyId(null);
            }}
          >
            Back to join
          </button>
        </div>
      </div>
    );
  }

  if (!joined) {
    return (
      <JoinForm
        initialRoom={initialRoom}
        connected={s.connected}
        error={error}
        onJoin={async (room, name) => {
          setError(null);
          const res = await s.joinSession(room.toUpperCase(), name);
          if (res.ok) {
            localStorage.setItem(PLAYER_TOKEN_KEY, res.token);
            localStorage.setItem(PLAYER_ROOM_KEY, room.toUpperCase());
            setMyId(res.playerId);
            setJoined(true);
          } else {
            setError(res.message);
          }
        }}
      />
    );
  }

  return <Lobby session={s} myId={myId} />;
}

function JoinForm({
  initialRoom,
  connected,
  error,
  onJoin,
}: {
  initialRoom?: string;
  connected: boolean;
  error: string | null;
  onJoin: (room: string, name: string) => void;
}) {
  const [room, setRoom] = useState(initialRoom ?? "");
  const [name, setName] = useState("");
  return (
    <div className="join-screen">
      {/* Stand-in logo. Looks like a brand mark to players; clicking it opens the
          host screen. A discreet host entrance — no visible "Host" label for players. */}
      <button
        type="button"
        className="logo-mark"
        title="Jackpardy"
        aria-label="Host access"
        onClick={() => { window.location.href = "/host"; }}
      >
        JP
      </button>
      <form
        className="card stack"
        style={{ maxWidth: 360, width: "100%" }}
        onSubmit={(e) => {
          e.preventDefault();
          onJoin(room, name);
        }}
      >
        <h1>Join Jackpardy</h1>
        {error && <div className="error">{error}</div>}
        <div>
          <label htmlFor="join-room">Room code</label>
          <input
            id="join-room"
            className="code-input"
            value={room}
            onChange={(e) => setRoom(e.target.value.toUpperCase())}
            maxLength={4}
            placeholder="ABCD"
            autoFocus={!initialRoom}
          />
        </div>
        <div>
          <label htmlFor="join-name">Your name</label>
          <input
            id="join-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoFocus={!!initialRoom}
          />
        </div>
        <button className="btn" type="submit" disabled={!connected || !room || !name.trim()}>
          {connected ? "Join" : "Connecting…"}
        </button>
        <div className="row" style={{ justifyContent: "center", fontSize: "0.8rem" }}>
          <span className={`status-dot ${connected ? "on" : "off"}`} />
          <span className="muted">{connected ? "Connected" : "Connecting…"}</span>
        </div>
      </form>
    </div>
  );
}

function Lobby({
  session,
  myId,
}: {
  session: ReturnType<typeof useSession>;
  myId: string | null;
}) {
  const snap = session.snapshot;
  const [newTeam, setNewTeam] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (!snap) return <div className="center"><p className="muted">Loading lobby…</p></div>;

  const me = snap.players.find((p) => p.id === myId) ?? null;
  const started = snap.started;

  async function createTeam(e: React.FormEvent) {
    e.preventDefault();
    if (!newTeam.trim()) return;
    const res = await session.createTeam(newTeam.trim());
    if (res.ok) setNewTeam("");
    else setError(res.message);
  }

  async function joinTeam(teamId: string | null) {
    const res = await session.joinTeam(teamId);
    if (!res.ok) setError(res.message);
  }

  // Group players by team for the roster display.
  const byTeam = new Map<string | null, Player[]>();
  for (const p of snap.players) {
    const key = p.teamId;
    if (!byTeam.has(key)) byTeam.set(key, []);
    byTeam.get(key)!.push(p);
  }

  // Game over: show the final scoreboard on the phone too.
  if (snap.gameOver) {
    return (
      <div className="container stack">
        <header className="row">
          <h1 style={{ margin: 0 }}>Final Scores</h1>
          <div className="spacer" />
          <span className="pill">{snap.scoreboard === "team" ? "Teams" : "Players"}</span>
        </header>
        <div className="card">
          <Scoreboard players={snap.players} teams={snap.teams} mode={snap.scoreboard} />
        </div>
      </div>
    );
  }

  return (
    <div className="container stack">
      <header className="row">
        <h1 style={{ margin: 0 }}>Lobby</h1>
        <div className="spacer" />
        <span className="pill">Room {snap.roomCode}</span>
      </header>

      {error && <div className="error">{error}</div>}

      <div className="card score-card">
        <div className="stack" style={{ gap: 2 }}>
          <span className="muted" style={{ fontSize: "0.85rem" }}>Your score</span>
          <span className="score-big">{me?.score ?? 0}</span>
          <div className="row-wrap" style={{ marginTop: 4 }}>
            <span style={{ fontWeight: 600 }}>{me?.name ?? "—"}</span>
            <span className="pill">{me?.teamId ? teamName(snap, me.teamId) : "Solo"}</span>
          </div>
        </div>
      </div>
      {/* RuLEEtte: the player's cards + a SPIN button gated by their turn. */}
      {started && snap.game?.mode === "roulette" && (
        <RoulettePlayer session={session} game={snap.game} myId={myId} />
      )}

      {started && snap.game?.phase === "clue" && snap.game.activeClue && (
        <div className="card stack" style={{ textAlign: "center" }}>
          <div className="row-wrap" style={{ justifyContent: "center" }}>
            <span className="pill gold">{snap.game.activeClue.value}</span>
            <strong>{snap.game.activeClue.columnLabel}</strong>
            {snap.game.activeClue.isDailyDouble && <span className="pill dd">Daily Double</span>}
          </div>
          {snap.game.activeClue.isDailyDouble && snap.game.activeClue.ddPlayerId ? (
            <p className="muted" style={{ margin: 0 }}>
              Daily Double —{" "}
              {snap.game.activeClue.ddPlayerId === myId ? "it's yours!" : "another player's turn."}
            </p>
          ) : snap.game.activeClue.prompt ? (
            <p style={{ fontSize: "1.05rem", margin: 0 }}>{snap.game.activeClue.prompt}</p>
          ) : (
            <p className="muted" style={{ margin: 0 }}>Daily Double — waiting for the wager…</p>
          )}
        </div>
      )}

      {/* Final Jackpardy: wager, then typed answer. Only for players seeded into it. */}
      {started && snap.game?.phase === "final" && snap.game.final && (
        <FinalPlayer
          session={session}
          final={snap.game.final}
          myId={myId}
          myScore={me?.score ?? 0}
        />
      )}

      {/* Buzzer only during normal Jackpardy board clues (not Daily Double, not Final,
          not RuLEEtte). */}
      {started &&
        snap.game?.mode !== "roulette" &&
        snap.game?.phase !== "final" &&
        !(snap.game?.phase === "clue" && snap.game.activeClue?.isDailyDouble) && (
          <Buzzer buzzer={snap.buzzer} myId={myId} onBuzz={() => session.buzz()} />
        )}

      {!started && (
        <div className="card stack">
          <h2>Select team</h2>
          <div className="team-select">
            <button
              className={`team-option ${me?.teamId == null ? "active" : ""}`}
              onClick={() => joinTeam(null)}
            >
              Solo
            </button>
            {snap.teams.map((t) => (
              <button
                key={t.id}
                className={`team-option ${me?.teamId === t.id ? "active" : ""}`}
                onClick={() => joinTeam(t.id)}
              >
                {t.name}
              </button>
            ))}
          </div>
          <form className="row" onSubmit={createTeam}>
            <input
              placeholder="Create a new team"
              value={newTeam}
              onChange={(e) => setNewTeam(e.target.value)}
            />
            <button className="btn" type="submit">Create</button>
          </form>
        </div>
      )}

      <div className="card stack">
        <h2>Everyone ({snap.players.length})</h2>
        {snap.teams.map((t) => (
          <div key={t.id} className="stack">
            <strong>{t.name}</strong>
            {(byTeam.get(t.id) ?? []).map((p) => (
              <PlayerRow key={p.id} player={p} isYou={p.id === myId} />
            ))}
            {(byTeam.get(t.id) ?? []).length === 0 && <span className="muted">— empty —</span>}
          </div>
        ))}
        <div className="stack">
          <strong>Solo</strong>
          {(byTeam.get(null) ?? []).map((p) => (
            <PlayerRow key={p.id} player={p} isYou={p.id === myId} />
          ))}
          {(byTeam.get(null) ?? []).length === 0 && <span className="muted">— none —</span>}
        </div>
      </div>
    </div>
  );
}

function PlayerRow({ player, isYou }: { player: Player; isYou: boolean }) {
  return (
    <div className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
      <span className={`status-dot ${player.connected ? "on" : "off"}`} />
      <span style={{ flex: 1 }}>
        {player.name}
        {isYou && <span className="muted"> (you)</span>}
      </span>
      <span className="pill gold">{player.score}</span>
    </div>
  );
}

/**
 * The player's buzzer. The server decides who's first; this just sends the tap and
 * reflects the authoritative buzzer state. Vibrates on a successful buzz where supported.
 */
function Buzzer({
  buzzer,
  myId,
  onBuzz,
}: {
  buzzer: BuzzerState;
  myId: string | null;
  onBuzz: () => Promise<Ack<{ winner: boolean }>>;
}) {
  const [busy, setBusy] = useState(false);

  const iWon = buzzer.winnerId !== null && buzzer.winnerId === myId;
  const someoneWon = buzzer.phase === "locked";
  const lockedOut = myId != null && buzzer.lockedOut.includes(myId);
  const canBuzz = buzzer.phase === "armed" && !lockedOut && !busy;

  async function handleBuzz() {
    if (!canBuzz) return;
    setBusy(true);
    // Fire-and-feedback: vibrate immediately for perceived instant response.
    if (navigator.vibrate) navigator.vibrate(60);
    try {
      const res = await onBuzz();
      if (res.ok && res.winner && navigator.vibrate) navigator.vibrate([40, 40, 120]);
    } finally {
      setBusy(false);
    }
  }

  // Decide the big button's label + class from the authoritative state.
  let label = "Waiting…";
  let cls = "buzzer waiting";
  if (buzzer.phase === "armed" && !lockedOut) { label = "BUZZ!"; cls = "buzzer live"; }
  else if (lockedOut && buzzer.phase === "armed") { label = "Locked out"; cls = "buzzer locked"; }
  else if (iWon) { label = "You're in!"; cls = "buzzer won"; }
  else if (someoneWon) { label = "Too late"; cls = "buzzer locked"; }

  return (
    <div className="card stack" style={{ alignItems: "center" }}>
      <button
        type="button"
        className={cls}
        onClick={handleBuzz}
        disabled={!canBuzz}
        aria-label="Buzzer"
      >
        {label}
      </button>
      {someoneWon && !iWon && <p className="muted">Someone buzzed first.</p>}
    </div>
  );
}

/**
 * Final Jackpardy on the player's phone: enter a wager (wager phase), then type an
 * answer (clue phase). A player not seeded into the Final (e.g. non-positive score)
 * just sees a spectator message.
 */
function FinalPlayer({
  session,
  final,
  myId,
  myScore,
}: {
  session: ReturnType<typeof useSession>;
  final: FinalView;
  myId: string | null;
  myScore: number;
}) {
  const [wager, setWager] = useState("");
  const [answer, setAnswer] = useState("");
  const [msg, setMsg] = useState<string | null>(null);

  const inFinal = myId != null && final.entries.some((e) => e.playerId === myId);

  if (!inFinal) {
    return (
      <div className="card stack" style={{ textAlign: "center" }}>
        <h2>Final Jackpardy</h2>
        <p className="muted">You're spectating this round.</p>
      </div>
    );
  }

  async function submitWager(e: React.FormEvent) {
    e.preventDefault();
    const w = Number(wager);
    if (Number.isNaN(w)) { setMsg("Wager must be a number"); return; }
    const res = await session.finalWager(w);
    setMsg(res.ok ? "Wager submitted ✓ (you can change it until the clue appears)" : res.message);
  }
  async function submitAnswer(e: React.FormEvent) {
    e.preventDefault();
    const res = await session.finalAnswer(answer);
    setMsg(res.ok ? "Answer submitted ✓" : res.message);
  }

  return (
    <div className="card stack">
      <div className="row-wrap">
        <h2 style={{ margin: 0 }}>Final Jackpardy</h2>
        <span className="pill gold">{final.category}</span>
      </div>
      {msg && <p className="muted" style={{ fontSize: "0.85rem" }}>{msg}</p>}

      {final.phase === "wager" && (
        <form className="stack" onSubmit={submitWager}>
          <label htmlFor="fw">Your wager (0 – {myScore})</label>
          <input
            id="fw"
            type="number"
            min={0}
            max={myScore}
            value={wager}
            onChange={(e) => setWager(e.target.value)}
          />
          <button className="btn" type="submit">Submit wager</button>
        </form>
      )}

      {final.phase === "clue" && (
        <>
          <p style={{ fontSize: "1.05rem" }}>{final.prompt}</p>
          <form className="stack" onSubmit={submitAnswer}>
            <label htmlFor="fa">Your answer</label>
            <input id="fa" value={answer} onChange={(e) => setAnswer(e.target.value)} />
            <button className="btn" type="submit">Submit answer</button>
          </form>
        </>
      )}

      {final.phase === "reveal" && (
        <p className="muted">Answers are locked. Watch the board for results!</p>
      )}
    </div>
  );
}

/**
 * RuLEEtte on the player's phone: their accumulated cards (rules + modifiers) and a
 * single large SPIN button, enabled only when the host has unlocked them (canSpin).
 * The SERVER decides the landing; the button disables on tap and while a spin is in
 * flight, and the result shows on the board (per the design, the phone is a controller).
 */
function RoulettePlayer({
  session,
  game,
  myId,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  myId: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const me = myId ? game.players.find((p) => p.id === myId) ?? null : null;
  const canSpin = !!me?.canSpin;
  const gameOver = game.phase === "gameover";
  const spinning = game.phase === "spinning";

  async function spin() {
    if (!canSpin || busy) return;
    setBusy(true);
    setError(null);
    if (navigator.vibrate) navigator.vibrate(40);
    try {
      const res = await session.rouletteSpin();
      if (!res.ok) setError(res.message);
    } finally {
      setBusy(false);
    }
  }

  // Result headline (from the board's authoritative result) for quick feedback.
  const resultText =
    game.result && (game.phase === "revealed" || game.phase === "gameover")
      ? game.result.kind === "end"
        ? "GAME END"
        : game.result.text
      : null;

  let label = "Waiting for host…";
  if (gameOver) label = "Game over";
  else if (canSpin && (busy || spinning)) label = "Spinning…";
  else if (canSpin) label = "SPIN";
  else if (spinning) label = "Spinning…";

  return (
    <div className="card stack" style={{ alignItems: "center", textAlign: "center" }}>
      <h2 style={{ margin: 0 }}>RuLEEtte</h2>
      {error && <div className="error">{error}</div>}

      {resultText && (
        <div className="row-wrap" style={{ justifyContent: "center" }}>
          <span className="pill gold">{gameOver ? "Final spin" : "Last result"}</span>
          <strong>{resultText}</strong>
        </div>
      )}

      <button
        type="button"
        className={`buzzer ${canSpin && !busy && !spinning ? "live" : "waiting"}`}
        onClick={spin}
        disabled={!canSpin || busy || spinning || gameOver}
        aria-label="Spin the wheel"
      >
        {label}
      </button>
      {!canSpin && !gameOver && (
        <p className="muted" style={{ margin: 0 }}>Watch the board — the host unlocks one spinner at a time.</p>
      )}

      {/* Your cards (rules + modifiers you've collected). */}
      <div className="stack" style={{ width: "100%", alignItems: "flex-start" }}>
        <strong>Your cards</strong>
        {me && me.cards.length > 0 ? (
          <div className="row-wrap">
            {me.cards.map((c) => (
              <span key={c.id} className={`pill ${c.kind === "rule" ? "gold" : ""}`}>
                {c.text}
              </span>
            ))}
          </div>
        ) : (
          <span className="muted">No rules yet — spin to collect them.</span>
        )}
      </div>
    </div>
  );
}

function teamName(snap: { teams: { id: string; name: string }[] }, id: string): string {
  return snap.teams.find((t) => t.id === id)?.name ?? "Team";
}
