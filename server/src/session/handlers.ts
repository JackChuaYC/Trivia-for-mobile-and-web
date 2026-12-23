/**
 * Socket.IO event handlers for session lifecycle + lobby.
 *
 * Flow:
 *  - Host authenticates with its host token, creates a session, joins its Socket.IO room.
 *  - Players join by room code into the same room.
 *  - Any state change -> broadcast a snapshot to the room so everyone re-renders.
 *
 * Socket.IO "rooms" are named groups of sockets. We use the room code as the room
 * name, so io.to(roomCode).emit(...) reaches exactly that session's members.
 */
import type { Server, Socket } from "socket.io";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
} from "@jackpardy/shared";
import { verifyHostToken } from "../auth.js";
import { sessionStore } from "./SessionStore.js";
import type { GameSession } from "./GameSession.js";
import { prisma } from "../db.js";
import { JackpardyMode } from "../modes/JackpardyMode.js";

type IO = Server<ClientToServerEvents, ServerToClientEvents, Record<string, never>, SocketData>;
type AppSocket = Socket<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>;

/** Broadcast the current state to everyone in the session's room. Players each get
 *  their own snapshot carrying their youId; the host gets a plain snapshot. */
function broadcast(io: IO, session: GameSession): void {
  // Everyone in the room gets the public snapshot (winner shown, full order hidden).
  io.to(session.roomCode).emit("session:update", session.snapshot());
  // The host additionally gets a snapshot that includes the full buzz order.
  if (session.hostSocketId) {
    io.to(session.hostSocketId).emit("session:update", session.snapshot({ isHost: true }));
  }
}

export function registerSessionHandlers(io: IO, socket: AppSocket): void {
  // ---- Host: create session ----
  socket.on("host:createSession", ({ hostToken }, ack) => {
    if (!verifyHostToken(hostToken)) {
      ack({ ok: false, message: "Invalid host token" });
      return;
    }
    const session = sessionStore.create();
    session.hostSocketId = socket.id;
    socket.data.role = "host";
    socket.data.roomCode = session.roomCode;
    void socket.join(session.roomCode);
    ack({ ok: true, roomCode: session.roomCode });
    broadcast(io, session);
  });

  // ---- Host: resume an existing session (after a refresh/reconnect) ----
  socket.on("host:resumeSession", ({ hostToken, roomCode }, ack) => {
    if (!verifyHostToken(hostToken)) {
      ack({ ok: false, message: "Invalid host token" });
      return;
    }
    const session = sessionStore.get(roomCode);
    if (!session) {
      ack({ ok: false, message: "That session no longer exists" });
      return;
    }
    // Rebind this new socket as the host of the surviving session.
    session.hostSocketId = socket.id;
    socket.data.role = "host";
    socket.data.roomCode = session.roomCode;
    void socket.join(session.roomCode);
    ack({ ok: true, roomCode: session.roomCode });
    broadcast(io, session);
  });

  // ---- Host: start game ----
  socket.on("host:start", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    session.start();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Host: close session ----
  socket.on("host:close", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    io.to(session.roomCode).emit("session:closed", { reason: "Host ended the session" });
    sessionStore.delete(session.roomCode);
    ack({ ok: true });
  });

  // ---- Host: assign team (override, any time) ----
  socket.on("host:assignTeam", ({ hostToken, playerId, teamId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    if (!session.assignTeam(playerId, teamId)) {
      ack({ ok: false, message: "Player or team not found" });
      return;
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Host: set score ----
  socket.on("host:setScore", ({ hostToken, playerId, score }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    if (!session.setScore(playerId, score)) {
      ack({ ok: false, message: "Player not found" });
      return;
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Host: adjust score (bonus/penalty) ----
  socket.on("host:adjustScore", ({ hostToken, playerId, delta }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    if (!session.adjustScore(playerId, delta)) {
      ack({ ok: false, message: "Player not found" });
      return;
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Host: kick player ----
  socket.on("host:kick", ({ hostToken, playerId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const player = session.getPlayer(playerId);
    session.removePlayer(playerId);
    // Tell the kicked player's socket (if connected) and refresh everyone.
    if (player?.socketId) {
      io.to(player.socketId).emit("session:closed", { reason: "Removed by host" });
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Player: join (new seat or reconnect by token) ----
  socket.on("player:join", ({ roomCode, name, token }, ack) => {
    const session = sessionStore.get(roomCode);
    if (!session) {
      ack({ ok: false, message: "No session with that room code" });
      return;
    }
    const trimmed = name.trim();
    let player = token ? session.reclaimSeat(token, socket.id, trimmed) : null;
    if (!player) {
      if (!trimmed) {
        ack({ ok: false, message: "Name is required" });
        return;
      }
      player = session.addPlayer(trimmed, socket.id);
    }
    socket.data.role = "player";
    socket.data.roomCode = session.roomCode;
    socket.data.playerId = player.id;
    void socket.join(session.roomCode);
    ack({ ok: true, token: player.token, playerId: player.id });
    broadcast(io, session);
  });

  // ---- Player: create team (before start only; host controls after) ----
  socket.on("player:createTeam", ({ name }, ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    if (session.started) {
      ack({ ok: false, message: "Game already started; ask the host to change teams" });
      return;
    }
    const player = session.getPlayer(socket.data.playerId!);
    if (!player) {
      ack({ ok: false, message: "You are not in this session" });
      return;
    }
    const team = session.createTeam(name);
    session.assignTeam(player.id, team.id);
    ack({ ok: true, teamId: team.id });
    broadcast(io, session);
  });

  // ---- Player: join team / go solo (before start only) ----
  socket.on("player:joinTeam", ({ teamId }, ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    if (session.started) {
      ack({ ok: false, message: "Game already started; ask the host to change teams" });
      return;
    }
    if (!session.assignTeam(socket.data.playerId!, teamId)) {
      ack({ ok: false, message: "Team not found" });
      return;
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Buzzer: host arms ----
  socket.on("host:armBuzzer", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    session.armBuzzer();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Buzzer: host resets to idle ----
  socket.on("host:resetBuzzer", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    session.resetBuzzer();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Buzzer: host re-opens after a wrong answer (missed player locked out) ----
  socket.on("host:reopenBuzzer", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    if (!session.reopenBuzzer()) {
      ack({ ok: false, message: "No one has buzzed yet to re-open" });
      return;
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Buzzer: a player buzzes ----
  socket.on("player:buzz", (ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    const result = session.buzz(socket.data.playerId!);
    if (!result.accepted) {
      ack({ ok: false, message: "Buzz not accepted" });
      return;
    }
    ack({ ok: true, winner: result.winner });
    broadcast(io, session);
  });

  // ---- Board: read-only big-screen display joins by room code ----
  socket.on("board:join", ({ roomCode }, ack) => {
    const session = sessionStore.get(roomCode);
    if (!session) {
      ack({ ok: false, message: "No session with that room code" });
      return;
    }
    socket.data.role = undefined; // board is a passive observer (not host, not player)
    socket.data.roomCode = session.roomCode;
    void socket.join(session.roomCode);
    ack({ ok: true });
    // Send the current public snapshot immediately so the board renders at once.
    socket.emit("session:update", session.snapshot());
  });

  // ---- Jackpardy: host loads a board (starts the game) ----
  socket.on("host:loadBoard", async ({ hostToken, boardId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const board = await prisma.jackpardyBoard.findUnique({
      where: { id: boardId },
      include: {
        slots: { orderBy: [{ column: "asc" }, { row: "asc" }], include: { question: true } },
      },
    });
    if (!board) {
      ack({ ok: false, message: "Board not found" });
      return;
    }
    if (board.slots.length === 0) {
      ack({ ok: false, message: "That board has no clues yet" });
      return;
    }
    // Map the Prisma board to the shared shape JackpardyMode expects.
    session.mode = new JackpardyMode({
      id: board.id,
      name: board.name,
      createdAt: board.createdAt.toISOString(),
      updatedAt: board.updatedAt.toISOString(),
      slots: board.slots.map((s) => ({
        id: s.id,
        boardId: s.boardId,
        questionId: s.questionId,
        columnLabel: s.columnLabel,
        column: s.column,
        row: s.row,
        value: s.value,
        isDailyDouble: s.isDailyDouble,
        question: {
          id: s.question.id,
          categoryId: s.question.categoryId,
          type: s.question.type as "text" | "image" | "audio" | "video",
          prompt: s.question.prompt,
          mediaUrl: s.question.mediaUrl ?? undefined,
          answer: s.question.answer,
          defaultValue: s.question.defaultValue,
          createdAt: s.question.createdAt.toISOString(),
          updatedAt: s.question.updatedAt.toISOString(),
        },
      })),
    });
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: host selects (reveals) a clue ----
  socket.on("host:selectClue", ({ hostToken, slotId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) {
      ack({ ok: false, message: "No Jackpardy board loaded" });
      return;
    }
    const res = mode.selectClue(slotId);
    if (!res.ok) {
      ack({ ok: false, message: res.message ?? "Cannot select that clue" });
      return;
    }
    // Reset the buzzer for the new clue (idle until the host arms it).
    session.resetBuzzer();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: host dismisses the active clue (no judging) ----
  socket.on("host:closeClue", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) {
      ack({ ok: false, message: "No Jackpardy board loaded" });
      return;
    }
    mode.closeClue();
    session.resetBuzzer();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: host judges the active clue for a player ----
  socket.on("host:judge", ({ hostToken, playerId, correct, amount }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) {
      ack({ ok: false, message: "No Jackpardy board loaded" });
      return;
    }
    if (!session.getPlayer(playerId)) {
      ack({ ok: false, message: "Player not found" });
      return;
    }
    const res = mode.judgeActive(correct, amount);
    if (!res.ok) {
      ack({ ok: false, message: res.message ?? "No active clue" });
      return;
    }
    session.adjustScore(playerId, res.delta);
    if (res.resolved) {
      // Clue finished (correct answer, or a Daily Double). Clear the buzzer.
      session.resetBuzzer();
    } else {
      // Wrong on a normal clue -> automatic steal: lock out this player, re-arm for the rest.
      session.stealReopen(playerId);
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: host sets the Daily Double wager (+ which player) ----
  socket.on("host:setDailyDouble", ({ hostToken, playerId, wager }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) {
      ack({ ok: false, message: "No Jackpardy board loaded" });
      return;
    }
    if (!session.getPlayer(playerId)) {
      ack({ ok: false, message: "Player not found" });
      return;
    }
    const res = mode.setDailyDoubleWager(playerId, wager);
    if (!res.ok) {
      ack({ ok: false, message: res.message ?? "Cannot set wager" });
      return;
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Disconnect: keep seats, drop host presence ----
  socket.on("disconnect", () => {
    const roomCode = socket.data.roomCode;
    if (!roomCode) return;
    const session = sessionStore.get(roomCode);
    if (!session) return;

    if (socket.data.role === "host" && session.hostSocketId === socket.id) {
      session.hostSocketId = null;
    } else if (socket.data.role === "player") {
      session.markDisconnected(socket.id); // seat kept for reconnect
    }
    broadcast(io, session);
  });
}

/** Resolve the host's session from a host-token-bearing event, or ack an error. */
function requireHostSession(
  socket: AppSocket,
  hostToken: string,
  ack: (res: { ok: false; message: string }) => void
): GameSession | null {
  if (!verifyHostToken(hostToken)) {
    ack({ ok: false, message: "Invalid host token" });
    return null;
  }
  const roomCode = socket.data.roomCode;
  const session = roomCode ? sessionStore.get(roomCode) : undefined;
  if (!session) {
    ack({ ok: false, message: "No active session on this connection" });
    return null;
  }
  return session;
}

/** Narrow the session's mode to JackpardyMode, or null if no Jackpardy game is active. */
function jackpardyMode(session: GameSession): JackpardyMode | null {
  return session.mode instanceof JackpardyMode ? session.mode : null;
}

/** Resolve the player's session, or ack an error. */
function playerSession(
  socket: AppSocket,
  ack: (res: { ok: false; message: string }) => void
): GameSession | null {
  const roomCode = socket.data.roomCode;
  const session = roomCode ? sessionStore.get(roomCode) : undefined;
  if (!session || !socket.data.playerId) {
    ack({ ok: false, message: "You are not in a session" });
    return null;
  }
  return session;
}
