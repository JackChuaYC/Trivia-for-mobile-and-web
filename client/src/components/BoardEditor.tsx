import { useEffect, useState } from "react";
import type {
  JackpardyBoard,
  BoardSlotWithQuestion,
  CategoryWithQuestions,
} from "@jackpardy/shared";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  TouchSensor,
  useSensor,
  useSensors,
  closestCenter,
  type DragStartEvent,
  type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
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
  // The column-heading input (replaces the old window.prompt).
  const [columnLabelInput, setColumnLabelInput] = useState("");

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

  // dnd-kit sensors. MUST be declared before any early return so hooks run in a
  // stable order every render (Rules of Hooks). Pointer for mouse/trackpad (3px
  // threshold so clicks still fire); Touch with a 2s long-press for phones.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 3 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 2000, tolerance: 8 } })
  );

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
    const label = columnLabelInput.trim();
    if (!label) { setError("Enter a column heading first"); return; }
    const newColumn = columns.length;
    setPendingLabel(label);
    setColumnLabelInput("");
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
   * Persist a new within-column order. `orderedSlotIds` is top-to-bottom; index maps
   * to row/value (0 -> 100, ... 4 -> 500). Because value is tied to row, reordering
   * also reassigns point values — the intended behavior.
   *
   * Rows are first parked at temporary (negative) rows to dodge the
   * @@unique([board,column,row]) constraint, then written to their final positions.
   */
  /** Persist a column's new order to the server (background). On failure, refetch to
   *  revert the optimistic local update. On success we keep the optimistic state (it
   *  already matches), so there's no visible snap-back while requests are in flight. */
  async function reorderColumn(orderedSlotIds: string[]) {
    try {
      // Phase 1: park each slot at a high, non-colliding temp row to free the target
      // rows. Must be >= 0 (the server rejects negative rows) and well above real rows
      // (0..4), so 100 + i never clashes with a final position or another parked slot.
      for (let i = 0; i < orderedSlotIds.length; i++) {
        await api.updateSlot(orderedSlotIds[i], { row: 100 + i });
      }
      // Phase 2: write final row + matching value in the new order.
      for (let i = 0; i < orderedSlotIds.length; i++) {
        await api.updateSlot(orderedSlotIds[i], { row: i, value: DEFAULT_VALUES[i] });
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to reorder");
      await reload(); // revert the optimistic update to the server's truth
    }
  }

  const activeDragSlot = dragId ? board.slots.find((s) => s.id === dragId) ?? null : null;

  function onDragEnd(e: DragEndEvent) {
    setDragId(null);
    const { active, over } = e;
    if (!over) return;
    const activeId = String(active.id);
    const overId = String(over.id);
    if (activeId === overId) return;
    const dragged = board.slots.find((s) => s.id === activeId);
    const target = board.slots.find((s) => s.id === overId);
    if (!dragged || !target || dragged.column !== target.column) return;

    // Build the new top-to-bottom order for that column.
    const colSlots = board.slots
      .filter((s) => s.column === dragged.column)
      .sort((a, b) => a.row - b.row);
    const ids = colSlots.map((s) => s.id);
    const from = ids.indexOf(activeId);
    const to = ids.indexOf(overId);
    if (from === -1 || to === -1) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]);

    // Optimistic update: apply the new rows/values to local state IMMEDIATELY so the
    // card stays where it was dropped (no snap-back while the server saves in the
    // background). reorderColumn reverts via reload() only if the save fails.
    const newRowById = new Map(ids.map((id, i) => [id, i]));
    setBoard((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        slots: prev.slots.map((s) =>
          s.column === dragged.column && newRowById.has(s.id)
            ? { ...s, row: newRowById.get(s.id)!, value: DEFAULT_VALUES[newRowById.get(s.id)!] }
            : s
        ),
      };
    });

    void reorderColumn(ids);
  }

  const columnCount = Math.max(columns.length, 1);

  return (
    <div className="stack">
      {error && <div className="error">{error}</div>}
      <div className="row">
        <button className="btn secondary" onClick={onBack}>← Back</button>
        <h2 style={{ margin: 0 }}>{board.name}</h2>
      </div>

      {/* Add a column: type a heading, then Add column (coherent with other inputs). */}
      <form
        className="row"
        onSubmit={(e) => { e.preventDefault(); addColumn(); }}
      >
        <input
          placeholder="New column heading (e.g. Movies)"
          value={columnLabelInput}
          onChange={(e) => setColumnLabelInput(e.target.value)}
        />
        <button
          className="btn"
          type="submit"
          disabled={!columnLabelInput.trim()}
          style={{ whiteSpace: "nowrap", minWidth: 130 }}
        >
          Add column
        </button>
      </form>

      <p className="muted">
        After <strong>Add column</strong>, pick up to 5 questions at once (1st → 100,
        up to 5th → 500). Click an empty cell to add one question. <strong>Drag</strong> a
        card to reorder it within its column (on a phone, press and hold ~2s, then drag).
        <strong> ☆ DD</strong> marks a single Daily Double; <strong>✕</strong> removes.
      </p>

      {/* Column-major layout so each column is its own sortable list. Dragging shows a
          DragOverlay (the card follows the pointer) and the list animates an open gap. */}
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={(e: DragStartEvent) => setDragId(String(e.active.id))}
        onDragCancel={() => setDragId(null)}
        onDragEnd={onDragEnd}
      >
        <div className="board-scroll">
          <div className="board-columns" style={{ gridTemplateColumns: `repeat(${columnCount}, minmax(160px, 1fr))` }}>
            {columns.length === 0 && <div className="board-head">Add a column to begin</div>}
            {columns.map((col, column) => {
              const colSlots = DEFAULT_VALUES.map((value, row) => ({ row, value, slot: slotAt(column, row) }));
              const filledIds = colSlots.filter((c) => c.slot).map((c) => c.slot!.id);
              return (
                <div key={column} className="stack" style={{ gap: 6 }}>
                  <div className="board-head">{col.label}</div>
                  <SortableContext items={filledIds} strategy={verticalListSortingStrategy}>
                    {colSlots.map(({ row, value, slot }) =>
                      slot ? (
                        <SortableCell
                          key={slot.id}
                          slot={slot}
                          onToggleDD={() => toggleDailyDouble(slot)}
                          onRemove={() => removeSlot(slot)}
                        />
                      ) : (
                        <button
                          type="button"
                          key={`${column}-${row}`}
                          className="board-cell empty"
                          onClick={() => setPicking({ column, row, value })}
                        >
                          + {value}
                        </button>
                      )
                    )}
                  </SortableContext>
                </div>
              );
            })}
          </div>
        </div>

        {/* The moving card under the pointer while dragging. */}
        <DragOverlay>
          {activeDragSlot ? (
            <div className="board-cell dragging-overlay">
              <span className="val">{activeDragSlot.value}</span>
              <span>{activeDragSlot.question.prompt.slice(0, 60)}</span>
            </div>
          ) : null}
        </DragOverlay>
      </DndContext>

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

/**
 * One draggable board cell (a placed question). Uses @dnd-kit's useSortable: the cell
 * animates out of the way to open a gap as another card is dragged over it. A dedicated
 * drag handle (⠿) carries the drag listeners so the DD/remove buttons stay clickable.
 */
function SortableCell({
  slot,
  onToggleDD,
  onRemove,
}: {
  slot: BoardSlotWithQuestion;
  onToggleDD: () => void;
  onRemove: () => void;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } =
    useSortable({ id: slot.id });

  const style: React.CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
    // Hide the original while its overlay is dragging; leaves the open gap.
    opacity: isDragging ? 0 : 1,
  };

  return (
    <div ref={setNodeRef} style={style} className="board-cell" title={`Answer: ${slot.question.answer}`}>
      <div className="row" style={{ gap: 6 }}>
        <span className="val">{slot.value}</span>
        {slot.isDailyDouble && <span className="pill dd">DD</span>}
        <div className="spacer" />
        {/* Drag handle — press/hold here (or anywhere not a button) to drag. */}
        <button
          type="button"
          className="btn secondary small drag-handle"
          title="Drag to reorder"
          aria-label="Drag to reorder"
          {...attributes}
          {...listeners}
        >
          ⠿
        </button>
      </div>
      <span style={{ flex: 1 }}>{slot.question.prompt.slice(0, 60)}</span>
      <div className="row" style={{ gap: 4, marginTop: 4 }}>
        <button
          type="button"
          className={`btn small ${slot.isDailyDouble ? "" : "secondary"}`}
          onClick={onToggleDD}
          title="Toggle Daily Double"
        >
          {slot.isDailyDouble ? "★ DD" : "☆ DD"}
        </button>
        <button type="button" className="btn danger small" onClick={onRemove} title="Remove from board">
          ✕
        </button>
      </div>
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
            Confirm board
          </button>
        </div>
      </div>
    </div>
  );
}
