import { useEffect, useState } from "react";
import type { BoardSummary, JackpardyView, Player, BuzzerState } from "@jackpardy/shared";
import { api, getToken, ApiError } from "../api.js";
import { useSession } from "../useSession.js";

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
  game: JackpardyView | null;
  buzzer: BuzzerState;
  players: Player[];
}) {
  const hostToken = getToken() ?? "";
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (game) return; // board already loaded; no need to list
    void api.listBoards().then(setBoards).catch(() => setBoards([]));
  }, [game]);

  // No board loaded yet: show the picker.
  if (!game) {
    return (
      <div className="card stack">
        <h2>Load a board</h2>
        {error && <div className="error">{error}</div>}
        {boards.length === 0 && <p className="muted">No boards yet. Create one in the Boards tab.</p>}
        {boards.map((b) => (
          <div key={b.id} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
            <span style={{ flex: 1, fontWeight: 600 }}>{b.name}</span>
            <span className="pill">{b.slotCount} clues</span>
            <button
              className="btn small"
              onClick={async () => {
                const res = await session.loadBoard(hostToken, b.id);
                if (!res.ok) setError(res.message);
              }}
            >
              Load
            </button>
          </div>
        ))}
      </div>
    );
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
              if (!cell) return <div key={`${col}-${row}`} className="board-cell empty" />;
              return (
                <button
                  type="button"
                  key={cell.slotId}
                  className="board-cell"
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
