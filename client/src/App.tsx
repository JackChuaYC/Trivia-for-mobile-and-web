import { useEffect, useState } from "react";
import { api, clearToken, getToken } from "./api.js";
import { Login } from "./components/Login.js";
import { Library } from "./components/Library.js";
import { Boards } from "./components/Boards.js";
import { HostSession } from "./components/HostSession.js";
import { PlayerApp } from "./components/PlayerApp.js";

type HostTab = "library" | "boards" | "session";

/**
 * Entry router (no router library yet — a simple URL check keeps Phase 3 lean):
 *  - "?join=CODE" or "?play" -> player app (phones scanning the QR land here).
 *  - otherwise -> host app (login + dashboard).
 */
export default function App() {
  const params = new URLSearchParams(window.location.search);
  const isPlayer = params.has("join") || params.has("play");

  if (isPlayer) {
    return <PlayerApp initialRoom={params.get("join") ?? undefined} />;
  }
  return <HostApp />;
}

function HostApp() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<HostTab>("session");

  useEffect(() => {
    if (!getToken()) {
      setAuthed(false);
      return;
    }
    void api.checkAuth().then(setAuthed);
  }, []);

  if (authed === null) {
    return <div className="center"><p className="muted">Loading…</p></div>;
  }
  if (!authed) {
    return <Login onLoggedIn={() => setAuthed(true)} />;
  }

  function logout() {
    clearToken();
    setAuthed(false);
  }

  return (
    <>
      <header className="app-header">
        <strong>Jackpardy — Host</strong>
        <button className="btn secondary small" onClick={logout}>Log out</button>
      </header>
      <div className="container">
        <nav className="tabs">
          <button className={`tab ${tab === "session" ? "active" : ""}`} onClick={() => setTab("session")}>
            Session
          </button>
          <button className={`tab ${tab === "library" ? "active" : ""}`} onClick={() => setTab("library")}>
            Question Library
          </button>
          <button className={`tab ${tab === "boards" ? "active" : ""}`} onClick={() => setTab("boards")}>
            Boards
          </button>
        </nav>
        {tab === "session" && <HostSession />}
        {tab === "library" && <Library />}
        {tab === "boards" && <Boards />}
      </div>
    </>
  );
}
