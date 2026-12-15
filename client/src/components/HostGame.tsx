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

  const winner = buzzer.winnerId ? players.find((p) => p.id === buzzer.winnerId) ?? null : null;
  const nameOf = (id: string) => players.find((p) => p.id === id)?.name ?? "—";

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

  return (
    <div className="card stack">
      <div className="row">
        <span className="pill gold">{clue.value}</span>
        <strong>{clue.columnLabel}</strong>
        {clue.isDailyDouble && <span className="pill dd">Daily Double</span>}
        <div className="spacer" />
        <button className="btn secondary small" onClick={() => session.closeClue(hostToken)}>
          Close (no score)
        </button>
      </div>
      {error && <div className="error">{error}</div>}

      {/* The clue, and the HOST-ONLY answer */}
      <div className="list-item">
        <span style={{ fontSize: "1.1rem" }}>{clue.prompt}</span>
        {clue.mediaUrl && <span className="muted" style={{ fontSize: "0.8rem" }}>media: {clue.mediaUrl}</span>}
        <span style={{ color: "var(--gold)" }}>Answer: {clue.answer}</span>
      </div>

      {/* Buzzer control + winner */}
      <div className="row-wrap">
        <button className="btn" onClick={arm}>
          {buzzer.phase === "idle" ? "Arm buzzer" : "Re-arm"}
        </button>
        <span className="pill">{buzzer.phase}</span>
        {winner && <span className="pill gold">{winner.name} buzzed first</span>}
      </div>

      {/* Judging. Custom amount overrides the clue value when filled. */}
      <div className="stack">
        <div className="row">
          <label htmlFor="custom-amt" style={{ margin: 0 }}>Custom amount (optional)</label>
        </div>
        <div className="row-wrap">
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
            Arm the buzzer and let a player buzz, or judge a specific player below.
          </p>
        )}

        {/* Judge any specific player (fallback / no-buzz situations) */}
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
