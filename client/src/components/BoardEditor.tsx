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
  // When set, the picker is in BULK mode: fill a whole column (rows 0..4 -> 100..500).
  const [bulkColumn, setBulkColumn] = useState<number | null>(null);
  // Label for a column being created (when the host clicks "+ Add column"). Held
  // in state so the picker that follows knows which heading to stamp on the slot.
  const [pendingLabel, setPendingLabel] = useState<string | null>(null);
  // Index of the slot currently being dragged (desktop drag-and-drop reorder).
  const [dragId, setDragId] = useState<string | null>(null);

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
    const newColumn = columns.length;
    setPendingLabel(label);
    // Open the picker in BULK mode: pick up to 5 at once to fill 100..500.
    setBulkColumn(newColumn);
  }

  // Fill a whole column from an ordered list of question ids (1st -> 100, ... 5th -> 500).
  async function assignColumn(questionIds: string[]) {
    if (bulkColumn === null) return;
    const label = pendingLabel ?? columns[bulkColumn]?.label ?? "Column";
    try {
      for (let row = 0; row < questionIds.length && row < DEFAULT_VALUES.length; row++) {
        await api.addSlot(boardId, {
          questionId: questionIds[row],
          columnLabel: label,
          column: bulkColumn,
          row,
          value: DEFAULT_VALUES[row],
        });
      }
      setPendingLabel(null);
      setBulkColumn(null);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to fill column");
    }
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

  /**
   * Swap two slots' positions (row + value), i.e. reorder within a column. Since a
   * slot's value is tied to its row, swapping rows also swaps point values — which is
   * the intended "reorder changes which question is worth what" behavior.
   * Used by both the up/down arrows and drag-and-drop.
   */
  async function swapSlots(a: BoardSlotWithQuestion, b: BoardSlotWithQuestion) {
    if (a.id === b.id) return;
    try {
      // Two-step to avoid the @@unique([board,column,row]) clash: park `a` at a temp
      // row first, then place `b` into a's old spot, then `a` into b's old spot.
      const TEMP_ROW = 999;
      await api.updateSlot(a.id, { row: TEMP_ROW, value: b.value });
      await api.updateSlot(b.id, { row: a.row, value: a.value });
      await api.updateSlot(a.id, { row: b.row });
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reorder");
    }
  }

  function moveSlot(slot: BoardSlotWithQuestion, dir: -1 | 1) {
    const target = slotAt(slot.column, slot.row + dir);
    if (target) void swapSlots(slot, target);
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
        <strong>+ Add column</strong> lets you pick up to 5 questions at once (1st → 100,
        up to 5th → 500). Click an empty cell to add one question. On a filled cell:
        drag it (or use <strong>↑ ↓</strong>) to reorder within the column,
        <strong> ☆ DD</strong> to mark a Daily Double, <strong>✕</strong> to remove.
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
                className={`board-cell ${dragId === slot.id ? "dragging" : ""}`}
                title={`Answer: ${slot.question.answer}`}
                // Desktop drag-and-drop reorder. Dropping onto another cell in the
                // SAME column swaps them (and their point values).
                draggable
                onDragStart={() => setDragId(slot.id)}
                onDragEnd={() => setDragId(null)}
                onDragOver={(e) => { if (dragId) e.preventDefault(); }}
                onDrop={() => {
                  const dragged = board.slots.find((s) => s.id === dragId);
                  if (dragged && dragged.column === slot.column) void swapSlots(dragged, slot);
                  setDragId(null);
                }}
              >
                <div className="row" style={{ gap: 6 }}>
                  <span className="val">{slot.value}</span>
                  {slot.isDailyDouble && <span className="pill dd">DD</span>}
                  <div className="spacer" />
                  {/* Arrow reorder — always works (touch-friendly, no DnD needed) */}
                  <button type="button" className="btn secondary small" title="Move up"
                    disabled={row === 0} onClick={() => moveSlot(slot, -1)}>↑</button>
                  <button type="button" className="btn secondary small" title="Move down"
                    disabled={row === DEFAULT_VALUES.length - 1} onClick={() => moveSlot(slot, 1)}>↓</button>
                </div>
                <span style={{ flex: 1 }}>{slot.question.prompt.slice(0, 60)}</span>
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

      {bulkColumn !== null && (
        <BulkQuestionPicker
          library={library}
          columnLabel={pendingLabel ?? "Column"}
          onConfirm={assignColumn}
          onClose={() => { setPendingLabel(null); setBulkColumn(null); }}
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

/**
 * Bulk picker: select up to 5 questions IN ORDER to fill a whole column.
 * The selection order maps to point values: 1st -> 100 ... 5th -> 500. Clicking a
 * selected question deselects it (and the remaining ones renumber).
 */
function BulkQuestionPicker({
  library,
  columnLabel,
  onConfirm,
  onClose,
}: {
  library: CategoryWithQuestions[];
  columnLabel: string;
  onConfirm: (orderedQuestionIds: string[]) => void;
  onClose: () => void;
}) {
  const [selected, setSelected] = useState<string[]>([]);

  function toggle(id: string) {
    setSelected((cur) => {
      if (cur.includes(id)) return cur.filter((x) => x !== id);
      if (cur.length >= 5) return cur; // cap at 5 (100..500)
      return [...cur, id];
    });
  }

  const orderOf = (id: string) => {
    const i = selected.indexOf(id);
    return i === -1 ? null : DEFAULT_VALUES[i];
  };

  return (
    <div className="modal-backdrop" onClick={onClose} role="presentation">
      <div
        className="card stack modal"
        role="dialog"
        aria-modal="true"
        aria-label={`Fill column ${columnLabel}`}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="row">
          <h3 style={{ margin: 0 }}>Fill “{columnLabel}” — pick up to 5</h3>
          <div className="spacer" />
          <button className="btn secondary small" onClick={onClose}>Cancel</button>
        </div>
        <p className="muted" style={{ fontSize: "0.85rem", margin: 0 }}>
          Tap questions in order: 1st = 100 points, up to 5th = 500. Tap again to deselect.
          You can also pick fewer than 5 and add the rest later.
        </p>
        <div className="row-wrap">
          {selected.length === 0
            ? <span className="muted">None selected yet.</span>
            : selected.map((id, i) => <span key={id} className="pill gold">{DEFAULT_VALUES[i]}</span>)}
        </div>

        {library.length === 0 && <p className="muted">Your library is empty. Add questions first.</p>}
        {library.map((cat) => (
          <div key={cat.id} className="stack">
            <strong>{cat.name}</strong>
            {cat.questions.map((q) => {
              const val = orderOf(q.id);
              return (
                <div
                  key={q.id}
                  className={`list-item ${val !== null ? "selected" : ""}`}
                  style={{ flexDirection: "row", alignItems: "center", cursor: "pointer" }}
                  onClick={() => toggle(q.id)}
                >
                  {val !== null
                    ? <span className="pill gold">{val}</span>
                    : <span className="pill">{q.type}</span>}
                  <span style={{ flex: 1 }}>{q.prompt.slice(0, 70)}</span>
                  <span className="muted">{val !== null ? "Selected" : "Tap to add"}</span>
                </div>
              );
            })}
          </div>
        ))}

        <div className="row">
          <div className="spacer" />
          <button
            className="btn"
            disabled={selected.length === 0}
            onClick={() => onConfirm(selected)}
          >
            Add {selected.length} to column
          </button>
        </div>
      </div>
    </div>
  );
}
