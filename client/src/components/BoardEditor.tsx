import { useEffect, useState } from "react";
import type {
  JackpardyBoard,
  BoardSlotWithQuestion,
  CategoryWithQuestions,
} from "@jackpardy/shared";
import { api, ApiError } from "../api.js";

// A standard Jackpardy board is columns of 5 ascending values. The host defines
// the columns (label + which category to draw from); rows are value tiers.
const DEFAULT_VALUES = [100, 200, 300, 400, 500];

/**
 * Edits one board. Model:
 *  - The host adds COLUMNS (each has a label + an optional source category).
 *  - Each column has rows at DEFAULT_VALUES; clicking an empty cell assigns a
 *    library question to that (column,row) as a BoardSlot.
 */
export function BoardEditor({ boardId, onBack }: { boardId: string; onBack: () => void }) {
  const [board, setBoard] = useState<JackpardyBoard | null>(null);
  const [library, setLibrary] = useState<CategoryWithQuestions[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [picking, setPicking] = useState<{ column: number; row: number; value: number } | null>(null);
  // Label for a column being created (when the host clicks "+ Add column"). Held
  // in state so the picker that follows knows which heading to stamp on the slot.
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);

  async function reload() {
    try {
      const [b, lib] = await Promise.all([api.getBoard(boardId), api.listCategories()]);
      setBoard(b);
      setLibrary(lib);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load board");
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boardId]);

  if (!board) {
    return (
      <div className="stack">
        {error && <div className="error">{error}</div>}
        <button className="btn secondary" onClick={onBack}>← Back</button>
        <p className="muted">Loading…</p>
      </div>
    );
  }

  // Derive the columns present on the board from its slots.
  const columns = deriveColumns(board.slots);
  const slotAt = (column: number, row: number) =>
    board.slots.find((s) => s.column === column && s.row === row) ?? null;

  function addColumn() {
    const label = window.prompt("Column heading (e.g. a category name)?")?.trim();
    if (!label) return;
    // A column is created implicitly by adding its first slot, so open the picker
    // for the first row of a new column index and remember the chosen label.
    const newColumn = columns.length;
    setPendingLabel(label);
    setPicking({ column: newColumn, row: 0, value: DEFAULT_VALUES[0] });
  }

  async function assignQuestion(questionId: string) {
    if (!picking) return;
    const label = pendingLabel ?? columns[picking.column]?.label ?? "Column";
    try {
      await api.addSlot(boardId, {
        questionId,
        columnLabel: label,
        column: picking.column,
        row: picking.row,
        value: picking.value,
      });
      setPendingLabel(null);
      setPicking(null);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to place question");
    }
  }

  async function removeSlot(slot: BoardSlotWithQuestion) {
    if (!confirm("Remove this question from the board? (It stays in the library.)")) return;
    try {
      await api.deleteSlot(slot.id);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to remove slot");
    }
  }

  async function toggleDailyDouble(slot: BoardSlotWithQuestion) {
    try {
      await api.updateSlot(slot.id, { isDailyDouble: !slot.isDailyDouble });
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to update slot");
    }
  }

  const columnCount = Math.max(columns.length, 1);

  return (
    <div className="stack">
      {error && <div className="error">{error}</div>}
      <div className="row">
        <button className="btn secondary" onClick={onBack}>← Back</button>
        <h2 style={{ margin: 0 }}>{board.name}</h2>
        <div className="spacer" />
        <button className="btn" onClick={addColumn}>+ Add column</button>
      </div>

      <p className="muted">
        Each column draws from your library. Click an empty cell to place a question.
        On a filled cell, use <strong>☆ DD</strong> to mark it a Daily Double, or
        <strong> ✕</strong> to remove it.
      </p>

      <div className="board-scroll">
      <div
        className="board-grid"
        style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(140px, 1fr))` }}
      >
        {/* headers */}
        {columns.map((col, i) => (
          <div key={`h-${i}`} className="board-head">{col.label}</div>
        ))}
        {columns.length === 0 && <div className="board-head">Add a column to begin</div>}

        {/* rows */}
        {DEFAULT_VALUES.map((value, row) =>
          columns.map((_, column) => {
            const slot = slotAt(column, row);
            return slot ? (
              <div
                key={`${column}-${row}`}
                className="board-cell"
                title={`Answer: ${slot.question.answer}`}
              >
                <span className="val">{slot.value}</span>
                <span style={{ flex: 1 }}>{slot.question.prompt.slice(0, 60)}</span>
                {slot.isDailyDouble && <span className="pill dd">Daily Double</span>}
                <div className="row" style={{ gap: 4, marginTop: 4 }}>
                  <button
                    type="button"
                    className={`btn small ${slot.isDailyDouble ? "" : "secondary"}`}
                    onClick={() => toggleDailyDouble(slot)}
                    title="Toggle Daily Double"
                  >
                    {slot.isDailyDouble ? "★ DD" : "☆ DD"}
                  </button>
                  <button
                    type="button"
                    className="btn danger small"
                    onClick={() => removeSlot(slot)}
                    title="Remove from board"
                  >
                    ✕
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                key={`${column}-${row}`}
                className="board-cell empty"
                onClick={() => setPicking({ column, row, value })}
              >
                + {value}
              </button>
            );
          })
        )}
      </div>
      </div>

      {picking && (
        <QuestionPicker
          library={library}
          onPick={assignQuestion}
          onClose={() => { setPendingLabel(null); setPicking(null); }}
        />
      )}
    </div>
  );
}

/** Build the column list (index + label) from the slots present. */
function deriveColumns(slots: BoardSlotWithQuestion[]): { label: string }[] {
  const byColumn = new Map<number, string>();
  for (const s of slots) {
    if (!byColumn.has(s.column)) byColumn.set(s.column, s.columnLabel);
  }
  const maxColumn = slots.reduce((m, s) => Math.max(m, s.column), -1);
  const cols: { label: string }[] = [];
  for (let i = 0; i <= maxColumn; i++) cols.push({ label: byColumn.get(i) ?? `Column ${i + 1}` });
  return cols;
}

/** Centered overlay modal listing library questions to assign to a cell.
 *  Clicking the backdrop (but not the modal body) closes it. */
function QuestionPicker({
  library,
  onPick,
  onClose,
}: {
  library: CategoryWithQuestions[];
  onPick: (questionId: string) => void;
  onClose: () => void;
}) {
  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="card stack modal"
        role="dialog"
        aria-modal="true"
        aria-label="Pick a question"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row">
          <h3 style={{ margin: 0 }}>Pick a question</h3>
          <div className="spacer" />
          <button className="btn secondary small" onClick={onClose}>Close</button>
        </div>
        {library.length === 0 && <p className="muted">Your library is empty. Add questions first.</p>}
        {library.map((cat) => (
          <div key={cat.id} className="stack">
            <strong>{cat.name}</strong>
            {cat.questions.map((q) => (
              <div key={q.id} className="list-item" style={{ flexDirection: "row", alignItems: "center" }}>
                <span className="pill">{q.type}</span>
                <span style={{ flex: 1 }}>{q.prompt.slice(0, 70)}</span>
                <button className="btn small" onClick={() => onPick(q.id)}>Use</button>
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
