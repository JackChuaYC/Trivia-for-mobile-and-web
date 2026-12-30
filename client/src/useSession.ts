/**
 * useSession — React hook that mirrors the server's authoritative session snapshot
 * and exposes typed helpers to send intents.
 *
 * The server owns the state; this hook just holds the latest snapshot the server
 * pushed and re-renders when it changes. Emits use Socket.IO acks (promise-wrapped)
 * so callers can await success/failure.
 */
import { useEffect, useState, useCallback } from "react";
import type { SessionSnapshot, Ack } from "@jackpardy/shared";
import { socket } from "./socket.js";

/** Promise-wrap a Socket.IO emit that expects an ack. */
function emitAck<T>(event: string, payload: unknown): Promise<Ack<T>> {
  return new Promise((resolve) => {
    // socket.emit is typed per-event elsewhere; this generic helper casts narrowly.
    (socket as unknown as {
      emit: (e: string, p: unknown, cb: (res: Ack<T>) => void) => void;
    }).emit(event, payload, resolve);
  });
}

export function useSession() {
  const [snapshot, setSnapshot] = useState<SessionSnapshot | null>(null);
  const [closedReason, setClosedReason] = useState<string | null>(null);
  const [connected, setConnected] = useState(socket.connected);

  useEffect(() => {
    const onConnect = () => setConnected(true);
    const onDisconnect = () => setConnected(false);
    const onUpdate = (snap: SessionSnapshot) => setSnapshot(snap);
    const onClosed = (p: { reason: string }) => {
      setClosedReason(p.reason);
      setSnapshot(null);
    };

    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    socket.on("session:update", onUpdate);
    socket.on("session:closed", onClosed);

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
      socket.off("session:update", onUpdate);
      socket.off("session:closed", onClosed);
    };
  }, []);

  // ---- Host intents ----
  const createSession = useCallback(
    (hostToken: string) =>
      emitAck<{ roomCode: string }>("host:createSession", { hostToken }),
    []
  );
  const resumeSession = useCallback(
    (hostToken: string, roomCode: string) =>
      emitAck<{ roomCode: string }>("host:resumeSession", { hostToken, roomCode }),
    []
  );
  const startGame = useCallback(
    (hostToken: string) => emitAck("host:start", { hostToken }),
    []
  );
  const closeSession = useCallback(
    (hostToken: string) => emitAck("host:close", { hostToken }),
    []
  );
  const assignTeam = useCallback(
    (hostToken: string, playerId: string, teamId: string | null) =>
      emitAck("host:assignTeam", { hostToken, playerId, teamId }),
    []
  );
  const setScore = useCallback(
    (hostToken: string, playerId: string, score: number) =>
      emitAck("host:setScore", { hostToken, playerId, score }),
    []
  );
  const adjustScore = useCallback(
    (hostToken: string, playerId: string, delta: number) =>
      emitAck("host:adjustScore", { hostToken, playerId, delta }),
    []
  );
  const kick = useCallback(
    (hostToken: string, playerId: string) => emitAck("host:kick", { hostToken, playerId }),
    []
  );

  // ---- Player intents ----
  const joinSession = useCallback(
    (roomCode: string, name: string, token?: string) =>
      emitAck<{ token: string; playerId: string }>("player:join", { roomCode, name, token }),
    []
  );
  const createTeam = useCallback(
    (name: string) => emitAck<{ teamId: string }>("player:createTeam", { name }),
    []
  );
  const joinTeam = useCallback(
    (teamId: string | null) => emitAck("player:joinTeam", { teamId }),
    []
  );

  // ---- Buzzer ----
  const armBuzzer = useCallback(
    (hostToken: string) => emitAck("host:armBuzzer", { hostToken }),
    []
  );
  const resetBuzzer = useCallback(
    (hostToken: string) => emitAck("host:resetBuzzer", { hostToken }),
    []
  );
  const reopenBuzzer = useCallback(
    (hostToken: string) => emitAck("host:reopenBuzzer", { hostToken }),
    []
  );
  const buzz = useCallback(
    () =>
      new Promise<Ack<{ winner: boolean }>>((resolve) => {
        // player:buzz takes only an ack (no payload).
        (socket as unknown as {
          emit: (e: string, cb: (res: Ack<{ winner: boolean }>) => void) => void;
        }).emit("player:buzz", resolve);
      }),
    []
  );

  // ---- Board display ----
  const joinBoard = useCallback(
    (roomCode: string) => emitAck("board:join", { roomCode }),
    []
  );

  // ---- Jackpardy game flow ----
  const loadBoard = useCallback(
    (hostToken: string, boardId: string) => emitAck("host:loadBoard", { hostToken, boardId }),
    []
  );
  const startRounds = useCallback(
    (hostToken: string, boardIds: string[], finalQuestionId?: string) =>
      emitAck("host:startRounds", { hostToken, boardIds, finalQuestionId }),
    []
  );
  const nextRound = useCallback(
    (hostToken: string) => emitAck("host:nextRound", { hostToken }),
    []
  );
  const startFinal = useCallback(
    (hostToken: string) => emitAck("host:startFinal", { hostToken }),
    []
  );
  const finalAdvance = useCallback(
    (hostToken: string) => emitAck("host:finalAdvance", { hostToken }),
    []
  );
  const finalJudge = useCallback(
    (hostToken: string, playerId: string, correct: boolean) =>
      emitAck("host:finalJudge", { hostToken, playerId, correct }),
    []
  );
  const finalWager = useCallback(
    (wager: number) => emitAck("player:finalWager", { wager }),
    []
  );
  const finalAnswer = useCallback(
    (answer: string) => emitAck("player:finalAnswer", { answer }),
    []
  );
  const endGame = useCallback(
    (hostToken: string) => emitAck("host:endGame", { hostToken }),
    []
  );
  const setScoreboard = useCallback(
    (hostToken: string, scoreboard: "player" | "team") =>
      emitAck("host:setScoreboard", { hostToken, scoreboard }),
    []
  );
  const selectClue = useCallback(
    (hostToken: string, slotId: string) => emitAck("host:selectClue", { hostToken, slotId }),
    []
  );
  const closeClue = useCallback(
    (hostToken: string) => emitAck("host:closeClue", { hostToken }),
    []
  );
  const setDailyDouble = useCallback(
    (hostToken: string, playerId: string, wager: number) =>
      emitAck("host:setDailyDouble", { hostToken, playerId, wager }),
    []
  );
  const judge = useCallback(
    (hostToken: string, playerId: string, correct: boolean, amount?: number) =>
      emitAck("host:judge", { hostToken, playerId, correct, amount }),
    []
  );

  return {
    snapshot,
    closedReason,
    connected,
    clearClosed: () => setClosedReason(null),
    // host
    createSession,
    resumeSession,
    startGame,
    closeSession,
    assignTeam,
    setScore,
    adjustScore,
    kick,
    // player
    joinSession,
    createTeam,
    joinTeam,
    // buzzer
    armBuzzer,
    resetBuzzer,
    reopenBuzzer,
    buzz,
    // board
    joinBoard,
    // jackpardy
    loadBoard,
    startRounds,
    nextRound,
    startFinal,
    finalAdvance,
    finalJudge,
    finalWager,
    finalAnswer,
    endGame,
    setScoreboard,
    selectClue,
    closeClue,
    setDailyDouble,
    judge,
  };
}
