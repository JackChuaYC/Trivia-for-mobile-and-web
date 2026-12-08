import { useEffect, useState } from "react";
import type { BoardSummary } from "@jackpardy/shared";
import { api, ApiError } from "../api.js";
import { BoardEditor } from "./BoardEditor.js";

/** Lists boards and lets the host create one or open the editor. */
export function Boards() {
  const [boards, setBoards] = useState<BoardSummary[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  async function reload() {
    try {
      setBoards(await api.listBoards());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load boards");
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  async function createBoard(e: React.FormEvent) {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const board = await api.createBoard(newName.trim());
      setNewName("");
      await reload();
      setEditingId(board.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to create board");
    }
  }

  async function removeBoard(id: string) {
    if (!confirm("Delete this board? (Questions stay in the library.)")) return;
    try {
      await api.deleteBoard(id);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete board");
    }
  }

  if (editingId) {
    return <BoardEditor boardId={editingId} onBack={() => { setEditingId(null); void reload(); }} />;
  }

  return (
    <div className="stack">
      {error && <div className="error">{error}</div>}
      <div className="card stack">
        <h2>Boards</h2>
        <form className="row" onSubmit={createBoard}>
          <input
            placeholder="New board name (e.g. Movie Night)"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
          />
          <button className="btn" type="submit">Create</button>
        </form>
        <div className="stack">
          {boards.length === 0 && <p className="muted">No boards yet.</p>}
          {boards.map((b) => (
            <div key={b.id} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
              <span style={{ flex: 1, fontWeight: 600 }}>{b.name}</span>
              <span className="pill">{b.slotCount} slots</span>
              <button className="btn small" onClick={() => setEditingId(b.id)}>Edit</button>
              <button className="btn danger small" onClick={() => removeBoard(b.id)}>Delete</button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
