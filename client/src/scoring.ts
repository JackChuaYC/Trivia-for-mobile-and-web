/**
 * Shared scoreboard math, used by the host, board display, and Scoreboard component
 * so the ranking rules live in one place.
 *
 * Rule (locked in steering): a player's score is individual; a team's score is the
 * SUM of its members' scores. Both lists are ranked high-to-low.
 */
import type { Player, Team } from "@jackpardy/shared";

export interface RankedRow {
  key: string;
  name: string;
  score: number;
}

/** Players ranked high-to-low by individual score. */
export function rankedPlayers(players: Player[]): RankedRow[] {
  return [...players]
    .sort((a, b) => b.score - a.score)
    .map((p) => ({ key: p.id, name: p.name, score: p.score }));
}

/** Teams ranked high-to-low by total score (sum of their members). */
export function rankedTeams(players: Player[], teams: Team[]): RankedRow[] {
  return teams
    .map((t) => ({
      key: t.id,
      name: t.name,
      score: players.filter((p) => p.teamId === t.id).reduce((sum, p) => sum + p.score, 0),
    }))
    .sort((a, b) => b.score - a.score);
}

/** Ranked rows for the requested scoreboard mode. */
export function rankedScores(
  players: Player[],
  teams: Team[],
  mode: "player" | "team"
): RankedRow[] {
  return mode === "team" ? rankedTeams(players, teams) : rankedPlayers(players);
}
