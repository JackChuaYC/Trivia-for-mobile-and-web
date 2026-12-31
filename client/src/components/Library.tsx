import { useEffect, useState } from "react";
import type { CategoryWithQuestions, Question, QuestionType } from "@jackpardy/shared";
import { api, ApiError } from "../api.js";

const QUESTION_TYPES: QuestionType[] = ["text", "image", "audio", "video"];

/** Manages the flat content library: categories and the questions within them. */
export function Library() {
  const [categories, setCategories] = useState<CategoryWithQuestions[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);

  async function reload() {
    try {
      const data = await api.listCategories();
      setCategories(data);
      if (!selectedId && data.length) setSelectedId(data[0].id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load library");
    }
  }

  useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addCategory(e: React.FormEvent) {
    e.preventDefault();
    if (!newCategory.trim()) return;
    try {
      const cat = await api.createCategory(newCategory.trim());
      setNewCategory("");
      setSelectedId(cat.id);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add category");
    }
  }

  async function removeCategory(id: string) {
    if (!confirm("Delete this category and all its questions?")) return;
    try {
      await api.deleteCategory(id);
      if (selectedId === id) setSelectedId(null);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete category");
    }
  }

  const selected = categories.find((c) => c.id === selectedId) ?? null;

  return (
    <div className="stack">
      {error && <div className="error">{error}</div>}
      <div className="grid-2">
        {/* Left: categories */}
        <div className="card stack">
          <h2>Categories</h2>
          <form className="row" onSubmit={addCategory}>
            <input
              placeholder="New category name"
              value={newCategory}
              onChange={(e) => setNewCategory(e.target.value)}
            />
            <button className="btn" type="submit">Add</button>
          </form>
          <div className="stack">
            {categories.length === 0 && <p className="muted">No categories yet.</p>}
            {categories.map((c) => (
              <div
                key={c.id}
                className={`list-item ${c.id === selectedId ? "selected" : ""}`}
                style={{ flexDirection: "row", alignItems: "center" }}
              >
                <button
                  className="btn secondary small"
                  onClick={() => setSelectedId(c.id)}
                  style={{ flex: 1, textAlign: "left" }}
                >
                  {c.name}
                </button>
                <span className="pill">{c.questions.length}</span>
                <button className="btn danger small" onClick={() => removeCategory(c.id)}>
                  Delete
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Right: questions in the selected category */}
        <div className="card stack">
          <h2>{selected ? `Questions — ${selected.name}` : "Questions"}</h2>
          {!selected ? (
            <p className="muted">Select a category to manage its questions.</p>
          ) : (
            <QuestionEditor category={selected} onChange={reload} onError={setError} />
          )}
        </div>
      </div>
    </div>
  );
}

/** Add/list/delete questions within one category. */
function QuestionEditor({
  category,
  onChange,
  onError,
}: {
  category: CategoryWithQuestions;
  onChange: () => Promise<void>;
  onError: (msg: string) => void;
}) {
  const [type, setType] = useState<QuestionType>("text");
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [defaultValue, setDefaultValue] = useState(100);
  const [uploading, setUploading] = useState(false);

  async function addQuestion(e: React.FormEvent) {
    e.preventDefault();
    try {
      await api.createQuestion({
        categoryId: category.id,
        type,
        prompt: prompt.trim(),
        answer: answer.trim(),
        mediaUrl: type !== "text" && mediaUrl.trim() ? mediaUrl.trim() : undefined,
        defaultValue,
      });
      setPrompt("");
      setAnswer("");
      setMediaUrl("");
      await onChange();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to add question");
    }
  }

  async function removeQuestion(q: Question) {
    if (!confirm("Delete this question?")) return;
    try {
      await api.deleteQuestion(q.id);
      await onChange();
    } catch (err) {
      onError(err instanceof ApiError ? err.message : "Failed to delete question");
    }
  }

  return (
    <div className="stack">
      <form className="stack" onSubmit={addQuestion}>
        <div className="row">
          <div style={{ width: 140 }}>
            <label>Type</label>
            <select value={type} onChange={(e) => setType(e.target.value as QuestionType)}>
              {QUESTION_TYPES.map((t) => (
                <option key={t} value={t}>{t}</option>
              ))}
            </select>
          </div>
          <div style={{ width: 120 }}>
            <label>Default value</label>
            <input
              type="number"
              min={100}
              step={100}
              value={defaultValue}
              onChange={(e) => setDefaultValue(Number(e.target.value))}
            />
          </div>
        </div>
        {type !== "text" && (
          <div className="stack" style={{ gap: 6 }}>
            <label>Media ({type}) — upload a file or paste a URL</label>
            <input
              type="file"
              accept={`${type}/*`}
              disabled={uploading}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                setUploading(true);
                try {
                  const res = await api.uploadMedia(file);
                  setMediaUrl(res.url);
                } catch (err) {
                  onError(err instanceof ApiError ? err.message : "Upload failed");
                } finally {
                  setUploading(false);
                  e.target.value = ""; // allow re-selecting the same file
                }
              }}
            />
            <input
              placeholder="https://…  (or an uploaded path appears here)"
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
            />
            {uploading && <span className="muted" style={{ fontSize: "0.8rem" }}>Uploading…</span>}
            {mediaUrl && !uploading && (
              <span className="muted" style={{ fontSize: "0.8rem" }}>Media set ✓</span>
            )}
          </div>
        )}
        <div>
          <label>
            Clue (shown to players)
            {type !== "text" && <span className="muted"> — optional if media is attached</span>}
          </label>
          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
          />
        </div>
        <div>
          <label>Answer (host only)</label>
          <input value={answer} onChange={(e) => setAnswer(e.target.value)} />
        </div>
        <button
          className="btn"
          type="submit"
          disabled={!answer.trim() || (!prompt.trim() && !mediaUrl.trim())}
        >
          Add question
        </button>
      </form>

      <div className="stack">
        {category.questions.length === 0 && <p className="muted">No questions yet.</p>}
        {category.questions.map((q) => (
          <div key={q.id} className="list-item">
            <div className="row-wrap">
              <span className="pill">{q.type}</span>
              <span className="pill gold">{q.defaultValue}</span>
              <span style={{ flex: 1 }}>{q.prompt}</span>
              <button className="btn danger small" onClick={() => removeQuestion(q)}>
                Delete
              </button>
            </div>
            <div className="muted" style={{ fontSize: "0.8rem" }}>Answer: {q.answer}</div>
          </div>
        ))}
      </div>
    </div>
  );
}
