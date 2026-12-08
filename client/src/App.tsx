import { useEffect, useState } from "react";
import { api, clearToken, getToken } from "./api.js";
import { Login } from "./components/Login.js";
import { Library } from "./components/Library.js";
import { Boards } from "./components/Boards.js";

type Tab = "library" | "boards";

/**
 * Host app shell. Decides between the login screen and the dashboard based on
 * whether a valid host token is present, then shows the Library/Boards tabs.
 */
export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null); // null = still checking
  const [tab, setTab] = useState<Tab>("library");

  useEffect(() => {
    // On load, if we have a stored token, verify it's still valid.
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
          <button
            className={`tab ${tab === "library" ? "active" : ""}`}
            onClick={() => setTab("library")}
          >
            Question Library
          </button>
          <button
            className={`tab ${tab === "boards" ? "active" : ""}`}
            onClick={() => setTab("boards")}
          >
            Boards
          </button>
        </nav>
        {tab === "library" ? <Library /> : <Boards />}
      </div>
    </>
  );
}
