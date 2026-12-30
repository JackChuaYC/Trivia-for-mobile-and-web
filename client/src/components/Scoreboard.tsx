import type { Player, Team } from "@jackpardy/shared";

/**
 * Final scoreboard, ranked high-to-low. Shows either individual players or team
 * totals (sum of members' scores). Used by both the host and the big-screen board,
 * driven by the host-controlled scoreboard mode so they stay in sync.
 */
export function Scoreboard({
  players,
  teams,
  mode,
  big = false,
}: {
  players: Player[];
  teams: Team[];
  mode: "player" | "team";
  /** Larger type for the big-screen board display. */
  big?: boolean;
}) {
  const rows =
    mode === "team"
      ? teams
          .map((t) => ({
            key: t.id,
            name: t.name,
            score: players.filter((p) => p.teamId === t.id).reduce((s, p) => s + p.score, 0),
          }))
          .sort((a, b) => b.score - a.score)
      : [...players]
          .sort((a, b) => b.score - a.score)
          .map((p) => ({ key: p.id, name: p.name, score: p.score }));

  if (rows.length === 0) {
    return <p className="muted">{mode === "team" ? "No teams." : "No players."}</p>;
  }

  return (
    <div className="stack">
      {rows.map((r, i) => (
        <div
          key={r.key}
          className={`list-item scoreboard-row ${i === 0 ? "leader" : ""}`}
          style={{ flexDirection: "row", alignItems: "center" }}
        >
          <span className="rank">{i + 1}</span>
          <span style={{ flex: 1, fontSize: big ? "1.4rem" : undefined, fontWeight: i === 0 ? 700 : 500 }}>
            {i === 0 ? "🏆 " : ""}{r.name}
          </span>
          <span className={big ? "scoreboard-score-big" : "pill gold"}>{r.score}</span>
        </div>
      ))}
    </div>
  );
}
