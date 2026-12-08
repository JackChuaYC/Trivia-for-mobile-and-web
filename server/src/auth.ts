/**
 * Single-host authentication.
 *
 * There is exactly one host, identified by a password set in HOST_PASSWORD.
 * On login we hand back a signed token; the client sends it on later requests.
 *
 * The token is an HMAC-signed value (not a JWT library, to keep dependencies
 * small and the mechanism visible). It carries an expiry and is signed with
 * SESSION_SECRET so it can't be forged without the secret.
 */
import crypto from "node:crypto";
import type { Request, Response, NextFunction } from "express";
import { config } from "./config.js";

const TOKEN_TTL_MS = 1000 * 60 * 60 * 12; // 12 hours

function sign(payload: string): string {
  return crypto.createHmac("sha256", config.sessionSecret).update(payload).digest("hex");
}

/** Issue a host token valid for TOKEN_TTL_MS. Format: "<expiryMs>.<signature>". */
export function issueHostToken(): string {
  const expiry = String(Date.now() + TOKEN_TTL_MS);
  return `${expiry}.${sign(expiry)}`;
}

/** Verify a host token: correct signature and not expired. */
export function verifyHostToken(token: string | undefined): boolean {
  if (!token) return false;
  const [expiryStr, signature] = token.split(".");
  if (!expiryStr || !signature) return false;
  // Constant-time compare to avoid timing attacks on the signature.
  const expected = sign(expiryStr);
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  return Number(expiryStr) > Date.now();
}

/** Compare a submitted password to HOST_PASSWORD in constant time. */
export function checkHostPassword(submitted: string): boolean {
  const a = Buffer.from(submitted);
  const b = Buffer.from(config.hostPassword);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Express middleware: reject requests without a valid host token. */
export function requireHost(req: Request, res: Response, next: NextFunction): void {
  const header = req.header("authorization") ?? "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!verifyHostToken(token)) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }
  next();
}
