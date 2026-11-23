/**
 * The single socket connection for the client.
 * Typed with the SAME shared event maps the server uses, so client emits and
 * listeners are checked against the exact server contract.
 */
import { io, type Socket } from "socket.io-client";
import type { ClientToServerEvents, ServerToClientEvents } from "@jackpardy/shared";

// In dev, the server URL comes from an env var; defaults to the local server.
const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001";

export const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(SERVER_URL, {
  autoConnect: true,
});
