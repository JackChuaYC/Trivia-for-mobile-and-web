/**
 * Socket.IO event contract shared by client and server.
 *
 * Socket.IO is typed with two maps:
 *  - ServerToClientEvents: messages the server pushes to clients.
 *  - ClientToServerEvents: messages a client sends to the server.
 *
 * Both sides import these so an event name or payload can never drift out of sync.
 * This file is a Phase-1 skeleton; events are added as features land (buzzer, board, etc.).
 */

import type { Player, Team } from "./domain.js";

/** Minimal snapshot of lobby state broadcast to everyone in a session. */
export interface LobbySnapshot {
  roomCode: string;
  players: Player[];
  teams: Team[];
  started: boolean;
}

export interface ServerToClientEvents {
  /** Sent whenever lobby membership/state changes. */
  "lobby:update": (snapshot: LobbySnapshot) => void;
  /** Generic error channel for user-facing messages. */
  "session:error": (payload: { message: string }) => void;
}

export interface ClientToServerEvents {
  /** A player joins a session by room code. token restores an existing seat if present. */
  "player:join": (
    payload: { roomCode: string; name: string; token?: string },
    ack: (result: { ok: true; token: string } | { ok: false; message: string }) => void
  ) => void;
}

/** Per-socket data the server attaches after authentication/join. */
export interface SocketData {
  role?: "host" | "player";
  sessionId?: string;
  playerId?: string;
}
