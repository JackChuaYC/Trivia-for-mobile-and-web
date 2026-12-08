/**
 * Host auth routes.
 *   POST /api/auth/login   { password } -> { token }
 *   GET  /api/auth/check   (Bearer token) -> 200 if valid
 */
import { Router } from "express";
import { checkHostPassword, issueHostToken, requireHost } from "../auth.js";
import { loginSchema } from "../validation.js";

export const authRouter = Router();

authRouter.post("/login", (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: "Password required" });
    return;
  }
  if (!checkHostPassword(parsed.data.password)) {
    res.status(401).json({ error: "Incorrect password" });
    return;
  }
  res.json({ token: issueHostToken() });
});

authRouter.get("/check", requireHost, (_req, res) => {
  res.json({ ok: true });
});
