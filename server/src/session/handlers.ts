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
import { JackpardyMode, type FinalQuestionInput } from "../modes/JackpardyMode.js";
import { RouletteMode } from "../modes/RouletteMode.js";
import type { JackpardyBoard, RouletteHolder, GameChangingModifierId } from "@jackpardy/shared";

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

  // ---- Jackpardy: host starts the game with up to 2 rounds + optional Final ----
  socket.on("host:startRounds", async ({ hostToken, boardIds, finalQuestionId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    if (boardIds.length < 1 || boardIds.length > 2) {
      ack({ ok: false, message: "Pick 1 or 2 boards" });
      return;
    }
    const boards = [];
    for (const id of boardIds) {
      const b = await fetchBoardShared(id);
      if (!b) { ack({ ok: false, message: `Board not found: ${id}` }); return; }
      if (b.slots.length === 0) { ack({ ok: false, message: `Board "${b.name}" has no clues` }); return; }
      boards.push(b);
    }
    let finalQuestion: FinalQuestionInput | undefined;
    if (finalQuestionId) {
      const q = await prisma.question.findUnique({
        where: { id: finalQuestionId },
        include: { category: true },
      });
      if (!q) { ack({ ok: false, message: "Final question not found" }); return; }
      finalQuestion = { category: q.category.name, prompt: q.prompt, answer: q.answer };
    }
    session.mode = new JackpardyMode(boards, finalQuestion);
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: advance to the next board round ----
  socket.on("host:nextRound", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) { ack({ ok: false, message: "No Jackpardy board loaded" }); return; }
    const res = mode.nextRound();
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot advance" }); return; }
    session.resetBuzzer();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: start Final Jackpardy ----
  socket.on("host:startFinal", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) { ack({ ok: false, message: "No Jackpardy board loaded" }); return; }
    // Eligible players: connected, with a positive score (can't wager with <= 0).
    const eligible = session.connectedPlayerIds().filter((id) => (session.getPlayer(id)?.score ?? 0) > 0);
    if (eligible.length === 0) { ack({ ok: false, message: "No eligible players (need a positive score)" }); return; }
    const res = mode.startFinal(eligible);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot start Final" }); return; }
    session.resetBuzzer();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: advance Final sub-phase (wager -> clue -> reveal) ----
  socket.on("host:finalAdvance", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) { ack({ ok: false, message: "No Jackpardy board loaded" }); return; }
    const res = mode.finalAdvance();
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot advance Final" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Jackpardy: host judges one Final answer (±wager) ----
  socket.on("host:finalJudge", ({ hostToken, playerId, correct }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) { ack({ ok: false, message: "No Jackpardy board loaded" }); return; }
    const res = mode.judgeFinal(playerId, correct);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot judge" }); return; }
    session.adjustScore(playerId, res.delta);
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Player: submit Final wager ----
  socket.on("player:finalWager", ({ wager }, ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) { ack({ ok: false, message: "No game active" }); return; }
    // Clamp the wager to [0, current score] — can't bet more than you have, or negative.
    const score = session.getPlayer(socket.data.playerId!)?.score ?? 0;
    const clamped = Math.max(0, Math.min(Math.round(wager), score));
    const res = mode.setFinalWager(socket.data.playerId!, clamped);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot set wager" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Player: submit Final answer ----
  socket.on("player:finalAnswer", ({ answer }, ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    const mode = jackpardyMode(session);
    if (!mode) { ack({ ok: false, message: "No game active" }); return; }
    const res = mode.setFinalAnswer(socket.data.playerId!, answer.trim());
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot submit answer" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Host: end the game (show final scoreboard) ----
  socket.on("host:endGame", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    session.gameOver = true;
    session.resetBuzzer();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- Host: toggle the scoreboard view (player/team) ----
  socket.on("host:setScoreboard", ({ hostToken, scoreboard }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    session.scoreboard = scoreboard === "team" ? "team" : "player";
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

  // ---- RuLEEtte: host starts the game (loads authored positions onto the wheel) ----
  socket.on("host:roulette:start", async ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const positions = await prisma.roulettePosition.findMany({
      orderBy: [{ order: "asc" }, { createdAt: "asc" }],
    });
    if (positions.length === 0) {
      ack({ ok: false, message: "No RuLEEtte positions authored yet" });
      return;
    }
    session.mode = new RouletteMode(
      positions.map((p) => ({
        id: p.id,
        rule: p.rule,
        flipText: p.flipText ?? null,
        innerType: p.innerType as "prompt" | "modifier" | "gamechanger",
        innerText: p.innerText,
        modifierId: (p.modifierId ?? null) as GameChangingModifierId | null,
        order: p.order,
        createdAt: p.createdAt.toISOString(),
        updatedAt: p.updatedAt.toISOString(),
      }))
    );
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host unlocks one player to spin (or locks all with null) ----
  socket.on("host:roulette:unlock", ({ hostToken, playerId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (playerId !== null && !session.getPlayer(playerId)) {
      ack({ ok: false, message: "Player not found" });
      return;
    }
    mode.unlock(playerId);
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host arms/disarms the game-end slot ----
  socket.on("host:roulette:armGameEnd", ({ hostToken, armed }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    mode.armGameEnd(!!armed);
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host gives a card between holders (player / host / golden rule) ----
  socket.on("host:roulette:transferCard", ({ hostToken, from, to, cardId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (!validHolder(session, from) || !validHolder(session, to)) {
      ack({ ok: false, message: "Unknown player" }); return;
    }
    const res = mode.transferCard(from, to, cardId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Transfer failed" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host sets/clears the Golden Rule ----
  socket.on("host:roulette:setGoldenRule", ({ hostToken, text, flipText }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    const trimmed = text?.trim() ? text.trim() : null;
    mode.setGoldenRule(trimmed, flipText?.trim() || undefined);
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host names themselves ----
  socket.on("host:roulette:setHostName", ({ hostToken, name }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    mode.setHostName(name ?? "");
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host spins as a contestant (rules attach to the host seat) ----
  socket.on("host:roulette:spin", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    const res = mode.hostSpin();
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot spin" }); return; }
    ack({ ok: true, slotIndex: res.slotIndex, targetRotation: res.targetRotation, spinNonce: res.spinNonce });
    broadcast(io, session);
  });

  // ---- RuLEEtte: a player accuses another player (from their phone) ----
  socket.on("player:roulette:accuse", ({ accusedId, ruleId }, ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    const accuser = session.getPlayer(socket.data.playerId!);
    if (!accuser) { ack({ ok: false, message: "Player not found" }); return; }
    // The accused is another player, or the host seat ("host").
    const accused =
      accusedId === "host"
        ? { id: "host", name: mode.hostDisplayName() }
        : (() => { const p = session.getPlayer(accusedId); return p ? { id: p.id, name: p.name } : null; })();
    if (!accused) { ack({ ok: false, message: "Player not found" }); return; }
    const res = mode.submitAccusation({ id: accuser.id, name: accuser.name }, accused, ruleId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Could not submit" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host adjudicates a queued accusation (valid → +1, false → -1) ----
  socket.on("host:roulette:resolveAccusation", ({ hostToken, accusationId, valid }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    const res = mode.resolveAccusation(accusationId, !!valid);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot resolve" }); return; }
    // Apply score deltas; the host seat ("host") has no score so it's skipped.
    if (res.accuserId && res.accuserId !== "host" && res.accuserDelta) {
      session.adjustScore(res.accuserId, res.accuserDelta);
    }
    if (res.accusedId && res.accusedId !== "host" && res.accusedDelta) {
      session.adjustScore(res.accusedId, res.accusedDelta);
    }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host delegates a mechanic to a player ----
  socket.on("host:roulette:assignTask", ({ hostToken, kind, assignedPlayerId, otherId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (!session.getPlayer(assignedPlayerId)) { ack({ ok: false, message: "Assigned player not found" }); return; }
    if (kind !== "flip" && otherId && otherId !== "host" && !session.getPlayer(otherId)) {
      ack({ ok: false, message: "Other player not found" }); return;
    }
    const res = mode.assignTask(kind, assignedPlayerId, otherId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot assign" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: host cancels the delegated task ----
  socket.on("host:roulette:cancelTask", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    mode.cancelTask();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: the assigned player completes the delegated task ----
  socket.on("player:roulette:submitTask", ({ myCardId, otherCardId }, ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    const res = mode.submitTask(socket.data.playerId!, myCardId, otherCardId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot complete task" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: LEFT (pass one card left per player) ----
  socket.on("host:roulette:left", ({ hostToken, picks }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    const res = mode.left(picks ?? {});
    if (!res.ok) { ack({ ok: false, message: res.message ?? "LEFT failed" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: CLONE ----
  socket.on("host:roulette:clone", ({ hostToken, source, cardId, target }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (!validHolder(session, source) || !validHolder(session, target)) {
      ack({ ok: false, message: "Unknown player" }); return;
    }
    const res = mode.clone(source, cardId, target);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Clone failed" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: FLIP ----
  socket.on("host:roulette:flip", ({ hostToken, holder, cardId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (!validHolder(session, holder)) { ack({ ok: false, message: "Unknown player" }); return; }
    const res = mode.flip(holder, cardId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Flip failed" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: SWAP ----
  socket.on("host:roulette:swap", ({ hostToken, a, aCardId, b, bCardId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (!validHolder(session, a) || !validHolder(session, b)) {
      ack({ ok: false, message: "Unknown player" }); return;
    }
    const res = mode.swap(a, aCardId, b, bCardId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Swap failed" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: AUSTRALIA ----
  socket.on("host:roulette:australia", ({ hostToken }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    mode.australia();
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: FREAKY FRIDAY ----
  socket.on("host:roulette:freakyFriday", ({ hostToken, aPlayerId, bPlayerId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (!session.getPlayer(aPlayerId) || !session.getPlayer(bPlayerId)) {
      ack({ ok: false, message: "Player not found" }); return;
    }
    const res = mode.freakyFriday(aPlayerId, bPlayerId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Freaky Friday failed" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: SHRED ----
  socket.on("host:roulette:shred", ({ hostToken, holder, cardId }, ack) => {
    const session = requireHostSession(socket, hostToken, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    if (!validHolder(session, holder)) { ack({ ok: false, message: "Unknown player" }); return; }
    const res = mode.shred(holder, cardId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Shred failed" }); return; }
    ack({ ok: true });
    broadcast(io, session);
  });

  // ---- RuLEEtte: the unlocked player spins (server decides the landing) ----
  socket.on("player:roulette:spin", (ack) => {
    const session = playerSession(socket, ack);
    if (!session) return;
    const mode = rouletteMode(session);
    if (!mode) { ack({ ok: false, message: "No RuLEEtte game active" }); return; }
    const playerId = socket.data.playerId!;
    // Only the host-unlocked player may spin (server-enforced turn gating).
    if (!mode.isActivePlayer(playerId)) {
      ack({ ok: false, message: "It's not your turn to spin" });
      return;
    }
    const res = mode.spin(playerId);
    if (!res.ok) { ack({ ok: false, message: res.message ?? "Cannot spin" }); return; }
    ack({ ok: true, slotIndex: res.slotIndex, targetRotation: res.targetRotation, spinNonce: res.spinNonce });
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

/** Narrow the session's mode to RouletteMode, or null if no RuLEEtte game is active. */
function rouletteMode(session: GameSession): RouletteMode | null {
  return session.mode instanceof RouletteMode ? session.mode : null;
}

/** A holder is valid if it's the host/golden seat, or a real player in this session. */
function validHolder(session: GameSession, holder: RouletteHolder): boolean {
  if (holder.kind === "player") return !!session.getPlayer(holder.id);
  return true;
}

/** Load a board from the DB and map it to the shared JackpardyBoard shape. */
async function fetchBoardShared(boardId: string): Promise<JackpardyBoard | null> {
  const board = await prisma.jackpardyBoard.findUnique({
    where: { id: boardId },
    include: {
      slots: { orderBy: [{ column: "asc" }, { row: "asc" }], include: { question: true } },
    },
  });
  if (!board) return null;
  return {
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
  };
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
