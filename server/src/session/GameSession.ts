/**
 * GameSession — the authoritative, in-memory state of one live session.
 *
 * This is the single source of truth for a running game. Clients never decide
 * state; they send intents (join, create team, buzz later) and the server mutates
 * this object, then broadcasts a snapshot. Nothing here is persisted to the DB —
 * a session is ephemeral and lives only while the game runs.
 *
 * Built mode-agnostic: Phase 3 handles players/teams/lifecycle. A GameMode
 * (Phase 5) will be attached to drive gameplay without this class needing to know
 * which mode it is.
 */
import crypto from "node:crypto";
import type {
  Player,
  Team,
  SessionSnapshot,
  BuzzerPhase,
} from "@jackpardy/shared";
import type { GameMode } from "../modes/GameMode.js";

interface InternalPlayer extends Player {
  /** Secret token the client stores to reclaim this seat on reconnect. Never sent to others. */
  token: string;
  /** The socket currently controlling this seat, or null when disconnected. */
  socketId: string | null;
}

export class GameSession {
  readonly roomCode: string;
  started = false;
  /** The host's socket id, so we can target host-only messages. */
  hostSocketId: string | null = null;

  /** The active game mode (Strategy), or null in the lobby / before a board is loaded. */
  mode: GameMode | null = null;

  /** true once the host ends the game (clients show the final scoreboard). */
  gameOver = false;
  /** Which scoreboard the host is showing; mirrored on the board display. */
  scoreboard: "player" | "team" = "player";

  private players = new Map<string, InternalPlayer>();
  private teams = new Map<string, Team>();

  // ---- Buzzer state ----
  private buzzerPhase: BuzzerPhase = "idle";
  /** player ids in server-arrival order for the current round. */
  private buzzOrder: string[] = [];
  /** players barred from buzzing this round (e.g. after a wrong answer re-open). */
  private lockedOut = new Set<string>();

  constructor(roomCode: string) {
    this.roomCode = roomCode;
  }

  // ---- Players ----

  /** Create a new seat. Returns the player and their secret reconnect token. */
  addPlayer(name: string, socketId: string): InternalPlayer {
    const id = crypto.randomUUID();
    const token = crypto.randomBytes(24).toString("hex");
    const player: InternalPlayer = {
      id,
      name,
      teamId: null,
      score: 0,
      connected: true,
      token,
      socketId,
    };
    this.players.set(id, player);
    return player;
  }

  /** Reclaim an existing seat via its secret token (reconnect). Returns it or null. */
  reclaimSeat(token: string, socketId: string, name: string): InternalPlayer | null {
    for (const player of this.players.values()) {
      if (player.token === token) {
        player.socketId = socketId;
        player.connected = true;
        if (name.trim()) player.name = name.trim();
        return player;
      }
    }
    return null;
  }

  getPlayer(playerId: string): InternalPlayer | undefined {
    return this.players.get(playerId);
  }

  getPlayerBySocket(socketId: string): InternalPlayer | undefined {
    for (const p of this.players.values()) if (p.socketId === socketId) return p;
    return undefined;
  }

  /** Mark a player disconnected (keeps their seat/score for reconnect). */
  markDisconnected(socketId: string): InternalPlayer | undefined {
    const p = this.getPlayerBySocket(socketId);
    if (p) {
      p.connected = false;
      p.socketId = null;
    }
    return p;
  }

  removePlayer(playerId: string): boolean {
    return this.players.delete(playerId);
  }

  /** Ids of all currently-connected players (used e.g. to seed Final Jackpardy). */
  connectedPlayerIds(): string[] {
    return [...this.players.values()].filter((p) => p.connected).map((p) => p.id);
  }

  setScore(playerId: string, score: number): boolean {
    const p = this.players.get(playerId);
    if (!p) return false;
    p.score = score;
    return true;
  }

  adjustScore(playerId: string, delta: number): boolean {
    const p = this.players.get(playerId);
    if (!p) return false;
    p.score += delta;
    return true;
  }

  // ---- Teams ----

  createTeam(name: string): Team {
    const team: Team = { id: crypto.randomUUID(), name: name.trim() || "Team" };
    this.teams.set(team.id, team);
    return team;
  }

  /** Assign a player to a team (or null = solo). Returns false if targets invalid. */
  assignTeam(playerId: string, teamId: string | null): boolean {
    const p = this.players.get(playerId);
    if (!p) return false;
    if (teamId !== null && !this.teams.has(teamId)) return false;
    p.teamId = teamId;
    return true;
  }

  // ---- Lifecycle ----

  start(): void {
    this.started = true;
  }

  // ---- Buzzer ----

  /** Arm the buzzer for a fresh round: buzzers live, winner + order + lockouts cleared. */
  armBuzzer(): void {
    this.buzzerPhase = "armed";
    this.buzzOrder = [];
    this.lockedOut.clear();
  }

  /** Reset to idle: nobody can buzz; clear everything. */
  resetBuzzer(): void {
    this.buzzerPhase = "idle";
    this.buzzOrder = [];
    this.lockedOut.clear();
  }

  /**
   * Re-open buzzing after a wrong answer: the current winner is locked out and the
   * buzzer re-arms for everyone else. Keeps prior lockouts (so repeated wrong answers
   * progressively exclude the players who missed). Returns false if there's no winner.
   */
  reopenBuzzer(): boolean {
    const winner = this.buzzOrder[0];
    if (!winner) return false;
    this.lockedOut.add(winner);
    this.buzzerPhase = "armed";
    this.buzzOrder = [];
    return true;
  }

  /**
   * Automatic steal: lock out the given player (who just answered wrong) and re-arm the
   * buzzer for everyone else. Prior lockouts accumulate. Used by the Jackpardy judge flow.
   */
  stealReopen(wrongPlayerId: string): void {
    this.lockedOut.add(wrongPlayerId);
    this.buzzerPhase = "armed";
    this.buzzOrder = [];
  }

  /**
   * Register a player's buzz. The SERVER decides order by arrival; the first eligible
   * buzz of an armed round becomes the winner and locks the buzzer.
   * Returns { accepted, winner } — accepted=false if not allowed (not armed, locked
   * out, or already buzzed this round).
   */
  buzz(playerId: string): { accepted: boolean; winner: boolean } {
    if (this.buzzerPhase !== "armed") return { accepted: false, winner: false };
    if (this.lockedOut.has(playerId)) return { accepted: false, winner: false };
    if (!this.players.has(playerId)) return { accepted: false, winner: false };
    if (this.buzzOrder.includes(playerId)) return { accepted: false, winner: false };

    this.buzzOrder.push(playerId);
    // The first to arrive wins and locks the buzzer.
    if (this.buzzOrder.length === 1) {
      this.buzzerPhase = "locked";
      return { accepted: true, winner: true };
    }
    return { accepted: true, winner: false };
  }

  /** True if no players remain connected AND the host is gone (candidate for cleanup). */
  isEmpty(): boolean {
    if (this.hostSocketId) return false;
    for (const p of this.players.values()) if (p.connected) return false;
    return true;
  }

  // ---- Snapshot ----

  /**
   * Public snapshot broadcast to clients. Strips secret tokens and socket ids.
   *
   * The full buzz `order` is host-only (decision: only the host sees the ordering).
   * Players and the board get the winner but an empty order list.
   */
  snapshot(opts?: { forPlayerId?: string; isHost?: boolean }): SessionSnapshot {
    const players: Player[] = [...this.players.values()].map((p) => ({
      id: p.id,
      name: p.name,
      teamId: p.teamId,
      score: p.score,
      connected: p.connected,
    }));
    return {
      roomCode: this.roomCode,
      players,
      teams: [...this.teams.values()],
      started: this.started,
      buzzer: {
        phase: this.buzzerPhase,
        winnerId: this.buzzOrder[0] ?? null,
        order: opts?.isHost ? [...this.buzzOrder] : [],
        lockedOut: [...this.lockedOut],
      },
      // Mode view is role-aware: the host's includes the active clue's answer.
      game: this.mode ? this.mode.view({ isHost: opts?.isHost ?? false }) : null,
      gameOver: this.gameOver,
      scoreboard: this.scoreboard,
      youId: opts?.forPlayerId,
    };
  }
}
