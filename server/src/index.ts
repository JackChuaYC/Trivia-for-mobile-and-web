/**
 * Server entry point.
 *
 * Two servers share one HTTP listener:
 *  - Express handles plain HTTP (REST API: question bank, host auth) — added in Phase 2.
 *  - Socket.IO handles the live session over WebSockets — fleshed out in Phases 3-5.
 *
 * Phase 1 wires both up with a health check and a connection log, so we can prove
 * the stack runs end to end before building features.
 */
import { createServer } from "node:http";
import express from "express";
import cors from "cors";
import { Server as SocketIOServer } from "socket.io";
import type {
  ClientToServerEvents,
  ServerToClientEvents,
  SocketData,
} from "@jackpardy/shared";
import { config, corsOrigin } from "./config.js";
import { requireHost } from "./auth.js";
import { authRouter } from "./routes/auth.js";
import { libraryRouter } from "./routes/library.js";
import { boardsRouter } from "./routes/boards.js";
import { uploadRouter } from "./routes/upload.js";
import { rouletteRouter } from "./routes/roulette.js";
import { registerSessionHandlers } from "./session/handlers.js";

const app = express();
app.use(cors({ origin: corsOrigin }));
app.use(express.json());

// Health check: used to confirm the server is up (and later by deploy platforms).
app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", mode: "jackpardy" });
});

// Uploaded question media is served publicly (players + board need to load it).
app.use("/uploads", express.static(config.uploadDir));

// Auth is public (that's where you get a token). Everything under /api after it
// that handles the question bank is gated behind requireHost.
app.use("/api/auth", authRouter);
app.use("/api", requireHost, uploadRouter);
app.use("/api", requireHost, libraryRouter);
app.use("/api", requireHost, boardsRouter);
app.use("/api", requireHost, rouletteRouter);

const httpServer = createServer(app);

// Socket.IO is generic over our shared event maps, so every emit/on is type-checked.
const io = new SocketIOServer<
  ClientToServerEvents,
  ServerToClientEvents,
  Record<string, never>,
  SocketData
>(httpServer, {
  cors: { origin: corsOrigin },
});

io.on("connection", (socket) => {
  console.log(`[socket] connected: ${socket.id}`);
  registerSessionHandlers(io, socket);
  socket.on("disconnect", (reason) => {
    console.log(`[socket] disconnected: ${socket.id} (${reason})`);
  });
});

httpServer.listen(config.port, () => {
  console.log(`[server] listening on http://localhost:${config.port}`);
  console.log(`[server] allowed client origins: ${config.clientOrigins.join(", ")}`);
});
