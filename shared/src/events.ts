/**
 * Socket.IO event contract shared by client and server.
 *
 * Socket.IO is typed with two maps:
 *  - ServerToClientEvents: messages the server pushes to clients.
 *  - ClientToServerEvents: messages a client sends to the server.
 *
 * Both sides import these so an event name or payload can never drift out of sync.
 * Phase 3 covers session lifecycle + lobby. Buzzer/gameplay events come in Phase 4+.
 */

import type { Player, Team } from "./domain.js";

/** Full state of a session that every member renders. The server is authoritative;
 *  clients only display this. Broadcast whenever anything changes. */
export interface SessionSnapshot {
  roomCode: string;
  players: Player[];
  teams: Team[];
  /** true once the host has started the game (self-service team changes then lock). */
  started: boolean;
  /** id of the player this snapshot is being sent to, when the recipient is a player. */
  youId?: string;
}

/** Standard ack result for request/response style events. */
export type Ack<T = Record<string, never>> =
  | ({ ok: true } & T)
  | { ok: false; message: string };

export interface ServerToClientEvents {
  /** Sent to everyone in a session whenever its state changes. */
  "session:update": (snapshot: SessionSnapshot) => void;
  /** The session ended (host closed it or disconnected permanently). */
  "session:closed": (payload: { reason: string }) => void;
  /** Generic user-facing error channel. */
  "session:error": (payload: { message: string }) => void;
}

export interface ClientToServerEvents {
  /** Host opens a new session. Requires a valid host token. Returns the room code. */
  "host:createSession": (
    payload: { hostToken: string },
    ack: (res: Ack<{ roomCode: string }>) => void
  ) => void;

  /** Host starts the game (locks player self-service team changes). */
  "host:start": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host ends the session. */
  "host:close": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host assigns a player to a team (or null = solo). Full override, any time. */
  "host:assignTeam": (
    payload: { hostToken: string; playerId: string; teamId: string | null },
    ack: (res: Ack) => void
  ) => void;

  /** Host sets a player's score to an exact value. */
  "host:setScore": (
    payload: { hostToken: string; playerId: string; score: number },
    ack: (res: Ack) => void
  ) => void;

  /** Host adds (or subtracts, if negative) points to a player. */
  "host:adjustScore": (
    payload: { hostToken: string; playerId: string; delta: number },
    ack: (res: Ack) => void
  ) => void;

  /** Host removes a player from the session. */
  "host:kick": (
    payload: { hostToken: string; playerId: string },
    ack: (res: Ack) => void
  ) => void;

  /**
   * A player joins a session by room code.
   * - If `token` is supplied and matches an existing seat, the player reclaims it
   *   (reconnect, keeping their score/team).
   * - Otherwise a new seat is created; the returned token must be stored by the client.
   */
  "player:join": (
    payload: { roomCode: string; name: string; token?: string },
    ack: (res: Ack<{ token: string; playerId: string }>) => void
  ) => void;

  /** Player creates a team and joins it. Only allowed before start. */
  "player:createTeam": (
    payload: { name: string },
    ack: (res: Ack<{ teamId: string }>) => void
  ) => void;

  /** Player joins an existing team (or null = go solo). Only allowed before start. */
  "player:joinTeam": (
    payload: { teamId: string | null },
    ack: (res: Ack) => void
  ) => void;
}

/** Per-socket data the server attaches after authentication/join. */
export interface SocketData {
  role?: "host" | "player";
  roomCode?: string;
  playerId?: string;
}
