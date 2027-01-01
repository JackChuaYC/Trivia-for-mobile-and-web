import { useEffect, useState } from "react";
import type {
  BoardSummary,
  JackpardyView,
  RouletteView,
  Player,
  BuzzerState,
  CategoryWithQuestions,
  FinalView,
} from "@jackpardy/shared";
import { api, getToken } from "../api.js";
import { useSession } from "../useSession.js";
import { rankedPlayers } from "../scoring.js";
import { HostRoulette } from "./HostRoulette.js";

/**
 * Host's Jackpardy game panel (PR 5a). Shown on the host Session tab once a session
 * exists. Flow: pick a board -> live board grid -> click a clue -> arm buzzer ->
 * judge the buzz winner (or any player) Correct (+value) / Wrong (-value) / custom.
 *
 * The host does ALL the clicking; players only buzz. This matches the face-to-face,
 * host-reads-aloud format.
 */
export function HostGame({
  session,
  game,
  buzzer,
  players,
}: {
  session: ReturnType<typeof useSession>;
  game: JackpardyView | RouletteView | null;
  buzzer: BuzzerState;
  players: Player[];
}) {
  const hostToken = getToken() ?? "";

  // RuLEEtte is active: its own host control panel.
  if (game?.mode === "roulette") {
    return <HostRoulette session={session} game={game} players={players} hostToken={hostToken} />;
  }

  // No game configured yet: pick a mode (Jackpardy rounds setup, or start RuLEEtte).
  if (!game) {
    return <ModePicker session={session} hostToken={hostToken} />;
  }

  // Final Jackpardy.
  if (game.phase === "final" && game.final) {
    return <HostFinal session={session} final={game.final} players={players} hostToken={hostToken} />;
  }

  // A board round is complete: advance to the next round or start Final.
  if (game.phase === "roundComplete") {
    return <HostRoundComplete session={session} game={game} players={players} hostToken={hostToken} />;
  }

  // A clue is revealed: show the host's clue + judging controls.
  if (game.phase === "clue" && game.activeClue) {
    return (
      <HostClue
        session={session}
        clue={game.activeClue}
        buzzer={buzzer}
        players={players}
        hostToken={hostToken}
      />
    );
  }

  // Board phase: the clickable grid.
  return <HostBoard session={session} game={game} hostToken={hostToken} />;
}

/**
 * Pre-game mode picker. Jackpardy is the default (its board/Final setup is shown
 * inline); RuLEEtte loads the authored positions onto the wheel and starts at once.
 */
function ModePicker({
  session,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  hostToken: string;
}) {
  const [mode, setMode] = useState<"jackpardy" | "roulette">("jackpardy");
  const [error, setError] = useState<string | null>(null);

  async function startRoulette() {
    setError(null);
    const res = await session.rouletteStart(hostToken);
    if (!res.ok) setError(res.message);
  }

  return (
    <div className="stack">
      <div className="card stack">
        <h2>Choose a game</h2>
        <div className="tabs" style={{ marginBottom: 0 }}>
          <button
            className={`tab ${mode === "jackpardy" ? "active" : ""}`}
            onClick={() => setMode("jackpardy")}
          >
            Jackpardy
          </button>
          <button
            className={`tab ${mode === "roulette" ? "active" : ""}`}
            onClick={() => setMode("roulette")}
          >
            RuLEEtte
          </button>
        </div>
        {mode === "roulette" && (
          <>
            {error && <div className="error">{error}</div>}
            <p className="muted">
              Loads the positions you authored in the <strong>RuLEEtte</strong> tab onto
              the wheel (plus a Game End slot) and starts the game. The wheel shows on the
              board display; players spin from their phones when you unlock them.
            </p>
            <button className="btn" onClick={startRoulette}>Start RuLEEtte</button>
          </>
        )}
      </div>
      {mode === "jackpardy" && <RoundsSetup session={session} hostToken={hostToken} />}
    </div>
  );
}

/** Up-front setup: pick round 1, optional round 2, optional Final question. */
function RoundsSetup({
  session,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  hostToken: string;
}) {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [library, setLibrary] = useState<CategoryWithQuestions[]>([]);
  const [round1, setRound1] = useState<string>("");
  const [round2, setRound2] = useState<string>("");
  const [finalQ, setFinalQ] = useState<string>("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void api.listBoards().then(setBoards).catch(() => setBoards([]));
    void api.listCategories().then(setLibrary).catch(() => setLibrary([]));
  }, []);

  async function start() {
    if (!round1) { setError("Pick at least Round 1"); return; }
    const boardIds = round2 ? [round1, round2] : [round1];
    const res = await session.startRounds(hostToken, boardIds, finalQ || undefined);
    if (!res.ok) setError(res.message);
  }

  return (
    <div className="card stack">
      <h2>Set up the game</h2>
      {error && <div className="error">{error}</div>}
      {boards.length === 0 && <p className="muted">No boards yet. Create one in the Boards tab.</p>}
      <div>
        <label htmlFor="r1">Round 1 board</label>
        <select id="r1" value={round1} onChange={(e) => setRound1(e.target.value)}>
          <option value="">Select…</option>
          {boards.map((b) => <option key={b.id} value={b.id}>{b.name} ({b.slotCount})</option>)}
        </select>
      </div>
      <div>
        <label htmlFor="r2">Round 2 board (optional — values are doubled)</label>
        <select id="r2" value={round2} onChange={(e) => setRound2(e.target.value)}>
          <option value="">None (single round)</option>
          {boards.filter((b) => b.id !== round1).map((b) => (
            <option key={b.id} value={b.id}>{b.name} ({b.slotCount})</option>
          ))}
        </select>
      </div>
      <div>
        <label htmlFor="fq">Final Jackpardy question (optional)</label>
        <select id="fq" value={finalQ} onChange={(e) => setFinalQ(e.target.value)}>
          <option value="">None</option>
          {library.map((cat) => (
            <optgroup key={cat.id} label={cat.name}>
              {cat.questions.map((q) => (
                <option key={q.id} value={q.id}>{q.prompt.slice(0, 60)}</option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>
      <button className="btn" onClick={start} disabled={!round1}>Confirm boards</button>
    </div>
  );
}

/** Interstitial when a board round's clues are all used. */
function HostRoundComplete({
  session,
  game,
  players,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: JackpardyView;
  players: Player[];
  hostToken: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const leader = rankedPlayers(players)[0];
  return (
    <div className="card stack">
      <h2>Round {game.round} complete</h2>
      {error && <div className="error">{error}</div>}
      {leader && <p className="muted">Leader: <strong>{leader.name}</strong> ({leader.score})</p>}
      <div className="row-wrap">
        {game.hasNextRound && (
          <button className="btn" onClick={async () => {
            const r = await session.nextRound(hostToken);
            if (!r.ok) setError(r.message);
          }}>
            Start Round {game.round + 1} (values doubled)
          </button>
        )}
        {/* Last board done: Final if configured, else end the game. */}
        {!game.hasNextRound && game.finalConfigured && (
          <button className="btn" onClick={async () => {
            const r = await session.startFinal(hostToken);
            if (!r.ok) setError(r.message);
          }}>
            Start Final Jackpardy
          </button>
        )}
        {!game.hasNextRound && !game.finalConfigured && (
          <button className="btn" onClick={async () => {
            if (!confirm("End game and show the final scoreboard?")) return;
            const r = await session.endGame(hostToken);
            if (!r.ok) setError(r.message);
          }}>
            End game → scoreboard
          </button>
        )}
      </div>
    </div>
  );
}

function HostBoard({
  session,
  game,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: JackpardyView;
  hostToken: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const rows = [...new Set(game.cells.map((c) => c.row))].sort((a, b) => a - b);

  async function pick(slotId: string) {
    const res = await session.selectClue(hostToken, slotId);
    if (!res.ok) setError(res.message);
  }

  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>{game.boardName}</h2>
        <div className="spacer" />
        <span className="muted" style={{ fontSize: "0.85rem" }}>Click a clue to reveal it</span>
      </div>
      {error && <div className="error">{error}</div>}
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
              const cell = game.cells.find((c) => c.column === col && c.row === row);
              if (!cell) return <div key={`${col}-${row}`} className="board-cell board-cell--display empty" />;
              return (
                <button
                  type="button"
                  key={cell.slotId}
                  className="board-cell board-cell--display"
                  disabled={cell.used}
                  onClick={() => pick(cell.slotId)}
                  style={cell.used ? { opacity: 0.35 } : undefined}
                >
                  <span className="val">{cell.value}</span>
                  {cell.isDailyDouble && <span className="pill dd">DD</span>}
                </button>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
}

function HostClue({
  session,
  clue,
  buzzer,
  players,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  clue: NonNullable<JackpardyView["activeClue"]>;
  buzzer: BuzzerState;
  players: Player[];
  hostToken: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState<string>("");
  // Daily Double wager form state.
  const [ddPlayer, setDdPlayer] = useState<string>("");
  const [ddWager, setDdWager] = useState<string>("");

  const winner = buzzer.winnerId ? players.find((p) => p.id === buzzer.winnerId) ?? null : null;
  const isDD = clue.isDailyDouble;
  const ddWagerSet = clue.ddWager != null; // wager entered -> DD clue is readable + judgeable
  const ddPlayerObj = clue.ddPlayerId ? players.find((p) => p.id === clue.ddPlayerId) ?? null : null;

  async function arm() {
    const res = await session.armBuzzer(hostToken);
    if (!res.ok) setError(res.message);
  }
  async function judge(correct: boolean, playerId: string) {
    const amount = custom.trim() ? Number(custom) : undefined;
    if (custom.trim() && Number.isNaN(amount)) { setError("Custom amount must be a number"); return; }
    const res = await session.judge(hostToken, playerId, correct, amount);
    if (res.ok) { setCustom(""); setError(null); }
    else setError(res.message);
  }
  async function submitWager(e: React.FormEvent) {
    e.preventDefault();
    const w = Number(ddWager);
    if (!ddPlayer) { setError("Pick the player for this Daily Double"); return; }
    if (Number.isNaN(w)) { setError("Wager must be a number"); return; }
    const res = await session.setDailyDouble(hostToken, ddPlayer, w);
    if (!res.ok) setError(res.message);
    else setError(null);
  }

  const header = (
    <div className="row">
      <span className="pill gold">{clue.value}</span>
      <strong>{clue.columnLabel}</strong>
      {isDD && <span className="pill dd">Daily Double</span>}
      <div className="spacer" />
      <button className="btn secondary small" onClick={() => session.closeClue(hostToken)}>
        Close (no score)
      </button>
    </div>
  );

  // --- Daily Double: wager step (before the clue is revealed/judged) ---
  if (isDD && !ddWagerSet) {
    return (
      <div className="card stack">
        {header}
        {error && <div className="error">{error}</div>}
        <p className="muted">
          Daily Double — the clue is hidden from players until the wager is in. Pick the
          player and enter the wager they said (any amount).
        </p>
        <form className="stack" onSubmit={submitWager}>
          <div>
            <label htmlFor="dd-player">Player</label>
            <select id="dd-player" value={ddPlayer} onChange={(e) => setDdPlayer(e.target.value)}>
              <option value="">Select…</option>
              {players.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.score})</option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="dd-wager">Wager</label>
            <input
              id="dd-wager"
              type="number"
              step={100}
              value={ddWager}
              onChange={(e) => setDdWager(e.target.value)}
            />
          </div>
          <button className="btn" type="submit">Lock wager &amp; reveal</button>
        </form>
        {/* Host can peek the answer even before the wager, but the clue text waits. */}
        <span className="muted" style={{ color: "var(--gold)", fontSize: "0.85rem" }}>
          Answer: {clue.answer}
        </span>
      </div>
    );
  }

  // --- Daily Double: wager locked -> reveal clue, judge for THAT player, ±wager, no buzzer ---
  if (isDD && ddWagerSet) {
    return (
      <div className="card stack">
        {header}
        {error && <div className="error">{error}</div>}
        <div className="list-item">
          <span style={{ fontSize: "1.1rem" }}>{clue.prompt}</span>
          {clue.mediaUrl && <span className="muted" style={{ fontSize: "0.8rem" }}>media: {clue.mediaUrl}</span>}
          <span style={{ color: "var(--gold)" }}>Answer: {clue.answer}</span>
        </div>
        <div className="row-wrap">
          <span className="pill gold">Wager {clue.ddWager}</span>
          <span className="pill">{ddPlayerObj?.name ?? "player"}</span>
        </div>
        <div className="row-wrap">
          <button className="btn" onClick={() => judge(true, clue.ddPlayerId!)}>
            Correct (+{clue.ddWager}) — {ddPlayerObj?.name}
          </button>
          <button className="btn danger" onClick={() => judge(false, clue.ddPlayerId!)}>
            Wrong (-{clue.ddWager}) — {ddPlayerObj?.name}
          </button>
        </div>
      </div>
    );
  }

  // --- Normal clue: buzzer + judging (wrong auto-re-opens the buzzer for a steal) ---
  return (
    <div className="card stack">
      {header}
      {error && <div className="error">{error}</div>}

      <div className="list-item">
        <span style={{ fontSize: "1.1rem" }}>{clue.prompt}</span>
        {clue.mediaUrl && <span className="muted" style={{ fontSize: "0.8rem" }}>media: {clue.mediaUrl}</span>}
        <span style={{ color: "var(--gold)" }}>Answer: {clue.answer}</span>
      </div>

      <div className="row-wrap">
        <button className="btn" onClick={arm}>
          {buzzer.phase === "idle" ? "Arm buzzer" : "Re-arm"}
        </button>
        <span className="pill">{buzzer.phase}</span>
        {winner && <span className="pill gold">{winner.name} buzzed first</span>}
        {buzzer.lockedOut.length > 0 && (
          <span className="muted" style={{ fontSize: "0.8rem" }}>
            Locked out: {buzzer.lockedOut.map((id) => players.find((p) => p.id === id)?.name ?? "—").join(", ")}
          </span>
        )}
      </div>

      <div className="stack">
        <div>
          <label htmlFor="custom-amt">Custom amount (optional, overrides value)</label>
          <input
            id="custom-amt"
            type="number"
            step={100}
            placeholder={`default ${clue.value}`}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            style={{ width: 160 }}
          />
        </div>
        {winner ? (
          <div className="row-wrap">
            <button className="btn" onClick={() => judge(true, winner.id)}>
              Correct (+{custom.trim() || clue.value}) — {winner.name}
            </button>
            <button className="btn danger" onClick={() => judge(false, winner.id)}>
              Wrong (-{custom.trim() || clue.value}) — {winner.name}
            </button>
          </div>
        ) : (
          <p className="muted" style={{ fontSize: "0.85rem" }}>
            {buzzer.phase === "armed"
              ? "Buzzers live — waiting for someone to buzz. A wrong answer re-opens for a steal."
              : "Arm the buzzer, or judge a specific player below."}
          </p>
        )}

        <details>
          <summary className="muted" style={{ cursor: "pointer" }}>Judge a specific player</summary>
          <div className="stack" style={{ marginTop: 8 }}>
            {players.map((p) => (
              <div key={p.id} className="row-wrap">
                <span style={{ flex: 1 }}>{p.name}</span>
                <button className="btn small" onClick={() => judge(true, p.id)}>Correct</button>
                <button className="btn danger small" onClick={() => judge(false, p.id)}>Wrong</button>
              </div>
            ))}
          </div>
        </details>
      </div>
    </div>
  );
}

/** Host's Final Jackpardy flow: wager -> clue -> reveal + per-player judging. */
function HostFinal({
  session,
  final,
  players,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  final: FinalView;
  players: Player[];
  hostToken: string;
}) {
  const [error, setError] = useState<string | null>(null);
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "—";

  async function advance() {
    const r = await session.finalAdvance(hostToken);
    if (!r.ok) setError(r.message);
  }
  async function judge(playerId: string, correct: boolean) {
    const r = await session.finalJudge(hostToken, playerId, correct);
    if (!r.ok) setError(r.message);
  }

  const wageredCount = final.entries.filter((e) => e.wager != null).length;
  const answeredCount = final.entries.filter((e) => e.answer != null).length;

  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>Final Jackpardy</h2>
        <div className="spacer" />
        <span className="pill">{final.phase}</span>
      </div>
      {error && <div className="error">{error}</div>}

      <div className="row-wrap">
        <span className="pill gold">Category: {final.category}</span>
      </div>

      {final.phase === "wager" && (
        <>
          <p className="muted">Players are entering wagers on their phones ({wageredCount}/{final.entries.length} in).</p>
          <button className="btn" onClick={advance}>Reveal clue → open answers</button>
        </>
      )}

      {final.phase === "clue" && (
        <>
          <div className="list-item">
            <span style={{ fontSize: "1.1rem" }}>{final.prompt}</span>
            <span style={{ color: "var(--gold)" }}>Answer: {final.answer}</span>
          </div>
          <p className="muted">Players are typing answers ({answeredCount}/{final.entries.length} in).</p>
          <button className="btn" onClick={advance}>Lock answers → reveal &amp; judge</button>
        </>
      )}

      {final.phase === "reveal" && (
        <div className="stack">
          <div className="list-item">
            <span style={{ fontSize: "1.1rem" }}>{final.prompt}</span>
            <span style={{ color: "var(--gold)" }}>Correct answer: {final.answer}</span>
          </div>
          {final.entries.map((e) => (
            <div key={e.playerId} className="list-item">
              <div className="row-wrap">
                <strong>{nameOf(e.playerId)}</strong>
                <span className="pill gold">wager {e.wager ?? 0}</span>
                {e.judged && <span className="pill">judged</span>}
              </div>
              <span>Answer: “{e.answer ?? "—"}”</span>
              {!e.judged && (
                <div className="row-wrap">
                  <button className="btn small" onClick={() => judge(e.playerId, true)}>Correct (+{e.wager ?? 0})</button>
                  <button className="btn danger small" onClick={() => judge(e.playerId, false)}>Wrong (-{e.wager ?? 0})</button>
                </div>
              )}
            </div>
          ))}
          <button
            className="btn"
            onClick={async () => {
              if (!confirm("End game and show the final scoreboard?")) return;
              const r = await session.endGame(hostToken);
              if (!r.ok) setError(r.message);
            }}
          >
            End game → scoreboard
          </button>
        </div>
      )}
    </div>
  );
}
