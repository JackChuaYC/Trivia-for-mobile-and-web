import { useEffect, useState } from "react";
import { socket } from "./socket.js";

const SERVER_URL = import.meta.env.VITE_SERVER_URL ?? "http://localhost:3001";

/**
 * Phase-1 smoke-test screen. It verifies the full stack is connected:
 *  - calls the REST health endpoint (Express)
 *  - shows the live WebSocket connection status (Socket.IO)
 * Real Host / Player screens replace this in later phases.
 */
export default function App() {
  const [health, setHealth] = useState<string>("checking…");
  const [socketStatus, setSocketStatus] = useState<string>("connecting…");

  useEffect(() => {
    fetch(`${SERVER_URL}/api/health`)
      .then((r) => r.json())
      .then((d) => setHealth(`ok (mode: ${d.mode})`))
      .catch(() => setHealth("unreachable"));

    const onConnect = () => setSocketStatus(`connected (${socket.id})`);
    const onDisconnect = () => setSocketStatus("disconnected");
    socket.on("connect", onConnect);
    socket.on("disconnect", onDisconnect);
    if (socket.connected) onConnect();

    return () => {
      socket.off("connect", onConnect);
      socket.off("disconnect", onDisconnect);
    };
  }, []);

  return (
    <main style={{ fontFamily: "system-ui, sans-serif", padding: "2rem", maxWidth: 520 }}>
      <h1>Jackpardy</h1>
      <p>Phase 1 scaffold — stack connectivity check.</p>
      <ul>
        <li>REST API (Express): <strong>{health}</strong></li>
        <li>WebSocket (Socket.IO): <strong>{socketStatus}</strong></li>
      </ul>
      <p style={{ color: "#666", fontSize: 14 }}>
        If both show connected, the client, server, and shared types are wired up.
      </p>
    </main>
  );
}
