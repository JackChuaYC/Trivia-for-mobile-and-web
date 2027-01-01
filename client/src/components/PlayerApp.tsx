import { useEffect, useState } from "react";
import type { Player, BuzzerState, Ack, FinalView, RouletteView } from "@jackpardy/shared";
import { useSession } from "../useSession.js";
import { Scoreboard } from "./Scoreboard.js";
import { LiveRouletteStage } from "../roulette/RouletteStage.js";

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

  // RuLEEtte (started, not session-over): the themed stage + the player's SPIN button,
  // matching the /roulette-stage look. Replaces the lobby chrome entirely (solo only —
  // no team UI in RuLEEtte).
  if (started && !snap.gameOver && snap.game?.mode === "roulette") {
    return <RoulettePlayer session={session} game={snap.game} myId={myId} />;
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

      {!started && snap.game?.mode !== "roulette" && (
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
        {snap.game?.mode === "roulette" ? (
          // RuLEEtte is solo-only — flat player list, no team grouping.
          snap.players.map((p) => <PlayerRow key={p.id} player={p} isYou={p.id === myId} />)
        ) : (
          <>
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
          </>
        )}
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
 * RuLEEtte on the player's phone. Renders the SAME themed stage as /roulette-stage
 * (the small-screen layout: whole wheel + nameplate cards on the retro theme), driven
 * by live state, with the player's SPIN button as the stage's center action.
 *
 * The SERVER decides the landing; the button is enabled only when the host has unlocked
 * this player (canSpin), and disables on tap / while a spin is in flight / at game over.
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
  // The holder currently being accused (opens the rule-picker pop-up), or null.
  const [accuseTarget, setAccuseTarget] = useState<string | null>(null);
  const [accuseMsg, setAccuseMsg] = useState<string | null>(null);

  const me = myId ? game.players.find((p) => p.id === myId) ?? null : null;
  const canSpin = !!me?.canSpin;
  const gameOver = game.phase === "gameover";
  const spinning = game.phase === "spinning";
  const disabled = !canSpin || busy || spinning || gameOver;

  // The host is accusable only once they hold an EXTRA rule beyond "Host the show"
  // (the secret-swappable mechanic — players don't know why it appears).
  const hostAccusable = game.hostCards.length > 1;

  async function spin() {
    if (disabled) return;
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

  let label = "WAITING FOR HOST";
  if (gameOver) label = "GAME OVER";
  else if (busy || spinning) label = "SPINNING…";
  else if (canSpin) label = "SPIN";

  // Resolve the holder being accused (a player or the host seat) + their rule cards.
  const target =
    accuseTarget === "host"
      ? { id: "host", name: game.hostName, cards: game.hostCards }
      : accuseTarget
        ? (() => {
            const p = game.players.find((pp) => pp.id === accuseTarget);
            return p ? { id: p.id, name: p.name, cards: p.cards } : null;
          })()
        : null;

  async function accuseRule(ruleId: string) {
    if (!accuseTarget) return;
    const res = await session.rouletteAccuse(accuseTarget, ruleId);
    setAccuseTarget(null);
    setAccuseMsg(res.ok ? "Accusation sent to the host." : res.message);
  }

  const action = (
    <div className="stack" style={{ alignItems: "center", gap: 10, width: "100%" }}>
      {error && <div className="error">{error}</div>}
      <button
        type="button"
        className="roulette-action"
        style={{ minWidth: 200, fontSize: "1.3rem" }}
        onClick={spin}
        disabled={disabled}
        aria-label="Spin the wheel"
      >
        {label}
      </button>
      {!canSpin && !gameOver && (
        <span className="roulette-prompt-label">Host unlocks one spinner at a time</span>
      )}
      {accuseMsg && <span className="roulette-accuse-msg">{accuseMsg}</span>}
    </div>
  );

  // A delegated mechanic assigned to ME: show the rule-picker task pop-up.
  const myTask = game.delegatedTask && game.delegatedTask.assignedPlayerId === myId ? game.delegatedTask : null;

  return (
    <>
      <LiveRouletteStage
        view={game}
        action={action}
        onAccuse={gameOver ? undefined : (id) => { setAccuseMsg(null); setAccuseTarget(id); }}
        accuseSelfId={myId}
        hostAccusable={hostAccusable}
      />
      {target && (
        <AccuseModal
          targetName={target.name}
          cards={target.cards}
          golden={game.goldenRule.text ? game.goldenRule.text : null}
          onPick={accuseRule}
          onClose={() => setAccuseTarget(null)}
        />
      )}
      {myTask && <DelegatedTaskModal task={myTask} session={session} />}
    </>
  );
}

/**
 * Pop-up for a host-delegated mechanic assigned to this player: they pick the rule(s)
 * and submit, which fires the mechanic. No cancel — the host owns cancelling.
 */
function DelegatedTaskModal({
  task,
  session,
}: {
  task: NonNullable<RouletteView["delegatedTask"]>;
  session: ReturnType<typeof useSession>;
}) {
  const [myCard, setMyCard] = useState<string | null>(null);
  const [otherCard, setOtherCard] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const title: Record<typeof task.kind, string> = {
    swap: `Swap a rule with ${task.otherName}`,
    give: `Give one of your rules to ${task.otherName}`,
    clone: `Copy one of your rules onto ${task.otherName}`,
    flip: "Flip one of your rules",
    shred: "Shred one of your rules (destroy it)",
  };
  const needsOther = task.kind === "swap";
  const canSubmit = !!myCard && (!needsOther || !!otherCard);

  async function submit() {
    if (!canSubmit) return;
    setErr(null);
    const res = await session.rouletteSubmitTask(myCard!, needsOther ? otherCard! : undefined);
    if (!res.ok) setErr(res.message);
    // On success the task clears server-side and this modal unmounts via the snapshot.
  }

  return (
    <div className="roulette-theme roulette-modal-backdrop" role="dialog" aria-modal="true" aria-label="Your task">
      <div className="roulette-modal">
        <div className="roulette-accuse-title">{title[task.kind]}</div>
        {err && <div className="error">{err}</div>}

        <span className="roulette-accuse-hint">
          {task.kind === "shred" ? "Your rule to shred:"
            : task.kind === "flip" ? "Your rule to flip:"
            : task.kind === "clone" ? "Your rule to copy:"
            : needsOther ? "Your rule to give up:"
            : "Your rule to give:"}
        </span>
        {task.myCards.length === 0 ? (
          <span className="roulette-accuse-hint">You have no rules to use.</span>
        ) : (
          <div className="roulette-cards">
            {task.myCards.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`roulette-card ${c.kind} ${c.isHostRule ? "host-rule" : ""} ${myCard === c.id ? "selected" : ""}`}
                onClick={() => setMyCard(c.id)}
              >
                {c.text}
              </button>
            ))}
          </div>
        )}

        {needsOther && (
          <>
            <span className="roulette-accuse-hint">{task.otherName}'s rule to take:</span>
            <div className="roulette-cards">
              {(task.otherCards ?? []).map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className={`roulette-card ${c.kind} ${c.isHostRule ? "host-rule" : ""} ${otherCard === c.id ? "selected" : ""}`}
                  onClick={() => setOtherCard(c.id)}
                >
                  {c.text}
                </button>
              ))}
              {(task.otherCards ?? []).length === 0 && (
                <span className="roulette-accuse-hint">{task.otherName} has no rules.</span>
              )}
            </div>
          </>
        )}

        <button className="btn" style={{ marginTop: 10 }} onClick={submit} disabled={!canSubmit}>
          Confirm
        </button>
      </div>
    </div>
  );
}

/**
 * Pop-up: the accuser picks which rule the target broke. Tapping a rule submits the
 * accusation to the host. Can cite one of the target's cards or the Golden Rule.
 */
function AccuseModal({
  targetName,
  cards,
  golden,
  onPick,
  onClose,
}: {
  targetName: string;
  cards: RouletteView["players"][number]["cards"];
  golden: string | null;
  onPick: (ruleId: string) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="roulette-theme roulette-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Accuse ${targetName}`}
      onClick={onClose}
    >
      <div className="roulette-modal" onClick={(e) => e.stopPropagation()}>
        <div className="roulette-accuse-title">Accuse {targetName} of breaking…</div>

        {/* The accused's own rules. */}
        {cards.length === 0 ? (
          <span className="roulette-accuse-hint">{targetName} has no rules of their own.</span>
        ) : (
          <div className="roulette-cards">
            {cards.map((c) => (
              <button
                key={c.id}
                type="button"
                className={`roulette-card ${c.kind} ${c.isHostRule ? "host-rule" : ""}`}
                onClick={() => onPick(c.id)}
              >
                {c.text}
              </button>
            ))}
          </div>
        )}

        {/* The shared Golden Rule (applies to everyone) — clearly separated. */}
        {golden && (
          <>
            <span className="roulette-accuse-hint" style={{ marginTop: 8 }}>…or the shared Golden Rule:</span>
            <div className="roulette-cards">
              <button type="button" className="roulette-card golden" onClick={() => onPick("golden")}>
                {golden} (Golden Rule)
              </button>
            </div>
          </>
        )}

        <button className="btn secondary small" style={{ marginTop: 10 }} onClick={onClose}>
          Cancel
        </button>
      </div>
    </div>
  );
}

function teamName(snap: { teams: { id: string; name: string }[] }, id: string): string {
  return snap.teams.find((t) => t.id === id)?.name ?? "Team";
}
