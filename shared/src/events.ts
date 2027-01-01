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

import type { Player, Team, JackpardyView, RouletteView, RouletteHolder } from "./domain.js";

/**
 * Buzzer phase:
 *  - "idle":   buzzer not active; nobody can buzz.
 *  - "armed":  buzzers live; the first player to buzz wins.
 *  - "locked": someone buzzed first (winnerId set); others locked out pending host judging.
 */
export type BuzzerPhase = "idle" | "armed" | "locked";

/** Public buzzer state broadcast to the room. */
export interface BuzzerState {
  phase: BuzzerPhase;
  /** The player who buzzed first this round (set when phase === "locked"). */
  winnerId: string | null;
  /** Ordered player ids by server arrival time (host-only detail; empty for players). */
  order: string[];
  /** Players locked out of the current (re-opened) round, e.g. after a wrong answer. */
  lockedOut: string[];
}

/** Full state of a session that every member renders. The server is authoritative;
 *  clients only display this. Broadcast whenever anything changes. */
export interface SessionSnapshot {
  roomCode: string;
  players: Player[];
  teams: Team[];
  /** true once the host has started the game (self-service team changes then lock). */
  started: boolean;
  /** current buzzer state. */
  buzzer: BuzzerState;
  /** Live game view when a game mode is active (null in the lobby / no mode loaded).
   *  Discriminated by `mode`. The host's view may include secrets others' do not. */
  game: JackpardyView | RouletteView | null;
  /** true once the host has ended the game — clients show the final scoreboard. */
  gameOver: boolean;
  /** Which scoreboard the host is showing; the board display mirrors it. */
  scoreboard: "player" | "team";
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

  /**
   * Host re-attaches to an EXISTING session after a refresh/reconnect. Requires a
   * valid host token + the room code. Rebinds this socket as the host of that session.
   * Fails if the session no longer exists (e.g. it was closed).
   */
  "host:resumeSession": (
    payload: { hostToken: string; roomCode: string },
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

  // ---- Buzzer (Phase 4) ----

  /** Host arms the buzzer: buzzers go live, lockout/winner reset. */
  "host:armBuzzer": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host resets the buzzer to idle (clears winner + any lockouts). */
  "host:resetBuzzer": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** A player hits their buzzer. The server stamps arrival order and picks the winner. */
  "player:buzz": (ack: (res: Ack<{ winner: boolean }>) => void) => void;

  /** A read-only big-screen board display attaches to a session by room code. */
  "board:join": (
    payload: { roomCode: string },
    ack: (res: Ack) => void
  ) => void;

  // ---- Jackpardy game flow ----

  /** Host reveals a clue by its slot id (phase -> "clue"). */
  "host:selectClue": (
    payload: { hostToken: string; slotId: string },
    ack: (res: Ack) => void
  ) => void;

  /** Host dismisses the active clue without judging, returning to the board. */
  "host:closeClue": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host sets the Daily Double wager + the player it's for (any amount). */
  "host:setDailyDouble": (
    payload: { hostToken: string; playerId: string; wager: number },
    ack: (res: Ack) => void
  ) => void;

  // ---- Jackpardy rounds + Final (Phase 5c) ----

  /**
   * Host configures and starts the game with up to 2 board rounds (chosen up front)
   * and an optional Final Jackpardy question. Round 2 values are auto-doubled server-side.
   */
  "host:startRounds": (
    payload: { hostToken: string; boardIds: string[]; finalQuestionId?: string },
    ack: (res: Ack) => void
  ) => void;

  /** Host advances from a completed board round to the next round. */
  "host:nextRound": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host begins Final Jackpardy (after the last board round). */
  "host:startFinal": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host advances the Final sub-phase: wager -> clue -> reveal. */
  "host:finalAdvance": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host judges one player's Final answer, applying +/-their wager. */
  "host:finalJudge": (
    payload: { hostToken: string; playerId: string; correct: boolean },
    ack: (res: Ack) => void
  ) => void;

  /** Player submits their Final Jackpardy wager (during the "wager" sub-phase). */
  "player:finalWager": (payload: { wager: number }, ack: (res: Ack) => void) => void;

  /** Player submits their typed Final answer (during the "clue" sub-phase). */
  "player:finalAnswer": (payload: { answer: string }, ack: (res: Ack) => void) => void;

  /** Host ends the game → everyone shows the final scoreboard. */
  "host:endGame": (payload: { hostToken: string }, ack: (res: Ack) => void) => void;

  /** Host toggles the scoreboard view (player vs. team); mirrored on the board. */
  "host:setScoreboard": (
    payload: { hostToken: string; scoreboard: "player" | "team" },
    ack: (res: Ack) => void
  ) => void;

  /**
   * Host judges the active clue for a player.
   * - correct=true  -> +amount to the player; clue marked used; back to board.
   * - correct=false -> -amount from the player; (PR 5b will auto-open the steal).
   * `amount` defaults to the clue value on the server if omitted (custom overrides it).
   */
  "host:judge": (
    payload: { hostToken: string; playerId: string; correct: boolean; amount?: number },
    ack: (res: Ack) => void
  ) => void;

  // ---- RuLEEtte (game mode 2) ----

  /** Host loads the authored positions onto the wheel and starts a RuLEEtte game. */
  "host:roulette:start": (
    payload: { hostToken: string },
    ack: (res: Ack) => void
  ) => void;

  /** Host unlocks the wheel for one player (or locks all with playerId = null). */
  "host:roulette:unlock": (
    payload: { hostToken: string; playerId: string | null },
    ack: (res: Ack) => void
  ) => void;

  /** Host arms/disarms the game-end slot (0% -> reachable at 1/N). */
  "host:roulette:armGameEnd": (
    payload: { hostToken: string; armed: boolean },
    ack: (res: Ack) => void
  ) => void;

  /** Host gives a card from one holder to another (player / host / golden rule). */
  "host:roulette:transferCard": (
    payload: { hostToken: string; from: RouletteHolder; to: RouletteHolder; cardId: string },
    ack: (res: Ack) => void
  ) => void;

  /** Host sets (or clears with text=null) the session-wide Golden Rule. */
  "host:roulette:setGoldenRule": (
    payload: { hostToken: string; text: string | null; flipText?: string },
    ack: (res: Ack) => void
  ) => void;

  /** Host names themselves (shown on their board nameplate). */
  "host:roulette:setHostName": (
    payload: { hostToken: string; name: string },
    ack: (res: Ack) => void
  ) => void;

  /** Host spins the wheel as a contestant — rules attach to the host seat. */
  "host:roulette:spin": (
    payload: { hostToken: string },
    ack: (res: Ack<{ slotIndex: number; targetRotation: number; spinNonce: number }>) => void
  ) => void;

  /**
   * A PLAYER accuses another player of breaking a specific rule (from their phone).
   * `accusedId` is the target player; `ruleId` is the cited card on them (or "golden").
   * The accusation is queued for the host to adjudicate.
   */
  "player:roulette:accuse": (
    payload: { accusedId: string; ruleId: string },
    ack: (res: Ack) => void
  ) => void;

  /**
   * Host adjudicates a queued accusation. Scoring is fixed: valid → +1 to the accuser;
   * false → -1 to the accuser.
   */
  "host:roulette:resolveAccusation": (
    payload: { hostToken: string; accusationId: string; valid: boolean },
    ack: (res: Ack) => void
  ) => void;

  /**
   * Host DELEGATES a mechanic to a player: the host picks the mechanic + participants,
   * the assigned player then chooses the rule(s) on their phone. `otherId` is a player
   * id or "host" (required for swap/give/clone). One delegated task at a time.
   */
  "host:roulette:assignTask": (
    payload: {
      hostToken: string;
      kind: "swap" | "give" | "clone" | "flip" | "shred";
      assignedPlayerId: string;
      otherId?: string;
    },
    ack: (res: Ack) => void
  ) => void;

  /** Host cancels the in-flight delegated task. */
  "host:roulette:cancelTask": (
    payload: { hostToken: string },
    ack: (res: Ack) => void
  ) => void;

  /** The assigned player submits their rule choice(s) for the delegated task. */
  "player:roulette:submitTask": (
    payload: { myCardId: string; otherCardId?: string },
    ack: (res: Ack) => void
  ) => void;

  // ---- Game-changing modifiers (host-triggered; engine executes) ----

  /** LEFT: each player passes one chosen card to the player on their left.
   *  `picks` maps playerId -> cardId (or null to pass nothing). */
  "host:roulette:left": (
    payload: { hostToken: string; picks: Record<string, string | null> },
    ack: (res: Ack) => void
  ) => void;

  /** CLONE: duplicate a holder's card onto a target holder. */
  "host:roulette:clone": (
    payload: { hostToken: string; source: RouletteHolder; cardId: string; target: RouletteHolder },
    ack: (res: Ack) => void
  ) => void;

  /** FLIP: invert one rule's text on a holder. */
  "host:roulette:flip": (
    payload: { hostToken: string; holder: RouletteHolder; cardId: string },
    ack: (res: Ack) => void
  ) => void;

  /** SWAP: exchange one card each between two holders. */
  "host:roulette:swap": (
    payload: { hostToken: string; a: RouletteHolder; aCardId: string; b: RouletteHolder; bCardId: string },
    ack: (res: Ack) => void
  ) => void;

  /** AUSTRALIA: flip every in-play rule + set the persistent accent. */
  "host:roulette:australia": (
    payload: { hostToken: string },
    ack: (res: Ack) => void
  ) => void;

  /** FREAKY_FRIDAY: two players swap their entire rule sets. */
  "host:roulette:freakyFriday": (
    payload: { hostToken: string; aPlayerId: string; bPlayerId: string },
    ack: (res: Ack) => void
  ) => void;

  /** SHRED: permanently remove a card from a holder. */
  "host:roulette:shred": (
    payload: { hostToken: string; holder: RouletteHolder; cardId: string },
    ack: (res: Ack) => void
  ) => void;

  /**
   * The unlocked player spins. The SERVER decides the landing slot and resolves the
   * onion (rule attach / inner trigger / game-end); the ack returns the target
   * rotation + nonce so this client animates, and a snapshot broadcasts to everyone.
   */
  "player:roulette:spin": (
    ack: (res: Ack<{ slotIndex: number; targetRotation: number; spinNonce: number }>) => void
  ) => void;
}

/** Per-socket data the server attaches after authentication/join. */
export interface SocketData {
  role?: "host" | "player";
  roomCode?: string;
  playerId?: string;
}
