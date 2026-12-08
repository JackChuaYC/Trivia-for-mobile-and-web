/**
 * SessionStore — the in-memory registry of all live sessions, keyed by room code.
 *
 * In-memory means: fast, simple, and tied to this one server process. If the server
 * restarts, live sessions are lost (acceptable for trivia night). Scaling to multiple
 * server instances later would move this to Redis; the interface would stay similar.
 */
import crypto from "node:crypto";
import { GameSession } from "./GameSession.js";

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"; // no I/O to avoid confusion with 1/0
const CODE_LENGTH = 4;

export class SessionStore {
  private sessions = new Map<string, GameSession>();

  /** Create a session with a fresh, unique room code. */
  create(): GameSession {
    const code = this.generateUniqueCode();
    const session = new GameSession(code);
    this.sessions.set(code, session);
    return session;
  }

  get(roomCode: string): GameSession | undefined {
    return this.sessions.get(roomCode.toUpperCase());
  }

  delete(roomCode: string): void {
    this.sessions.delete(roomCode.toUpperCase());
  }

  private generateUniqueCode(): string {
    for (let attempt = 0; attempt < 50; attempt++) {
      let code = "";
      for (let i = 0; i < CODE_LENGTH; i++) {
        const idx = crypto.randomInt(CODE_ALPHABET.length);
        code += CODE_ALPHABET[idx];
      }
      if (!this.sessions.has(code)) return code;
    }
    throw new Error("Could not generate a unique room code");
  }
}

/** Single shared store for the server process. */
export const sessionStore = new SessionStore();
