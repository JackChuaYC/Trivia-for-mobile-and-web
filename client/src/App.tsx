import { useEffect, useState } from "react";
import { api, clearToken, getToken } from "./api.js";
import { Login } from "./components/Login.js";
import { Library } from "./components/Library.js";
import { Boards } from "./components/Boards.js";
import { HostSession } from "./components/HostSession.js";
import { PlayerApp } from "./components/PlayerApp.js";
import { BoardDisplay } from "./components/BoardDisplay.js";
import { RouletteStageDemo } from "./roulette/RouletteStage.js";
import { RouletteLibrary } from "./components/RouletteLibrary.js";

/** Primary host sections. "Question Library" + "Boards" are nested under Jackpardy. */
type HostTab = "session" | "jackpardy" | "roulette";
type JackpardyTab = "library" | "boards";

/**
 * Entry router (no router library — a simple path check keeps things lean):
 *  - "/host" -> host app (login + dashboard).
 *  - everything else -> player app (the default; contestants are the majority and
 *    shouldn't have to touch URL queries). A scanned QR deep-links "/?code=CODE"
 *    to pre-fill the room code, but typing the bare site URL also lands here.
 */
export default function App() {
  const path = window.location.pathname;
  const params = new URLSearchParams(window.location.search);

  // /host -> host control panel
  if (path === "/host" || path.startsWith("/host/")) {
    return <HostApp />;
  }
  // /board?code=XXXX -> read-only big-screen display
  if (path === "/board" || path.startsWith("/board/")) {
    return <BoardDisplay roomCode={params.get("code") ?? undefined} />;
  }
  // /roulette-stage -> RuLEEtte stage + wheel (standalone theme preview with demo data)
  if (path === "/roulette-stage" || path.startsWith("/roulette-stage/")) {
    return <RouletteStageDemo />;
  }
  // default -> player join app
  const code = params.get("code") ?? params.get("join") ?? undefined;
  return <PlayerApp initialRoom={code} />;
}

function HostApp() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<HostTab>("session");
  // Sub-tab within Jackpardy (Question Library / Boards).
  const [jackpardyTab, setJackpardyTab] = useState<JackpardyTab>("library");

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
          <button className={`tab ${tab === "jackpardy" ? "active" : ""}`} onClick={() => setTab("jackpardy")}>
            Jackpardy
          </button>
          <button className={`tab ${tab === "roulette" ? "active" : ""}`} onClick={() => setTab("roulette")}>
            RuLEEtte
          </button>
        </nav>

        {/* Jackpardy sub-navigation: Question Library + Boards. */}
        {tab === "jackpardy" && (
          <nav className="tabs subtabs" aria-label="Jackpardy content">
            <button
              className={`tab ${jackpardyTab === "library" ? "active" : ""}`}
              onClick={() => setJackpardyTab("library")}
            >
              Question Library
            </button>
            <button
              className={`tab ${jackpardyTab === "boards" ? "active" : ""}`}
              onClick={() => setJackpardyTab("boards")}
            >
              Boards
            </button>
          </nav>
        )}

        {tab === "session" && <HostSession />}
        {tab === "jackpardy" && jackpardyTab === "library" && <Library />}
        {tab === "jackpardy" && jackpardyTab === "boards" && <Boards />}
        {tab === "roulette" && <RouletteLibrary />}
      </div>
    </>
  );
}
