import { useEffect, useState } from "react";
import type { RoulettePosition, RouletteInnerType, GameChangingModifierId } from "@jackpardy/shared";
import { api, ApiError } from "../api.js";

/**
 * Host authoring UI for the RuLEEtte content library: wheel POSITIONS, each an
 * "onion" of an outer rule + an inner prompt/modifier. Lives in the /host dashboard
 * (Jackpardy host styling), not on the themed roulette stage.
 */
export function RouletteLibrary() {
  const [positions, setPositions] = useState<RoulettePosition[]>([]);
  const [error, setError] = useState<string | null>(null);

  // New-position form state.
  const [rule, setRule] = useState("");
  const [flipText, setFlipText] = useState("");
  const [innerType, setInnerType] = useState<RouletteInnerType>("prompt");
  const [innerText, setInnerText] = useState("");
  const [modifierId, setModifierId] = useState<GameChangingModifierId>("flip");

  async function reload() {
    try {
      setPositions(await api.listRoulettePositions());
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to load positions");
    }
  }

  useEffect(() => {
    void reload();
  }, []);

  async function addPosition(e: React.FormEvent) {
    e.preventDefault();
    // A game-changer inner needs only a modifier chosen; prompt/modifier need text.
    const needsText = innerType !== "gamechanger";
    if (!rule.trim() || (needsText && !innerText.trim())) return;
    try {
      await api.createRoulettePosition({
        rule: rule.trim(),
        flipText: flipText.trim() || null,
        innerType,
        innerText: innerText.trim(),
        modifierId: innerType === "gamechanger" ? modifierId : null,
        order: positions.length,
      });
      setRule("");
      setFlipText("");
      setInnerText("");
      setInnerType("prompt");
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to add position");
    }
  }

  async function removePosition(id: string) {
    if (!confirm("Delete this wheel position?")) return;
    try {
      await api.deleteRoulettePosition(id);
      await reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Failed to delete position");
    }
  }

  return (
    <div className="stack">
      {error && <div className="error">{error}</div>}

      <div className="card stack">
        <h2>RuLEEtte wheel positions</h2>
        <p className="muted" style={{ fontSize: "0.85rem" }}>
          Each position is an “onion”: the <strong>rule</strong> is revealed when a player
          first lands on it; its inner <strong>prompt</strong> or <strong>modifier</strong>
          triggers when anyone lands on it again. Game End is the innermost layer of
          every onion (reachable once a position is used up and you arm it).
        </p>
        <form className="stack" onSubmit={addPosition}>
          <div>
            <label htmlFor="r-rule">Rule (outer layer)</label>
            <input
              id="r-rule"
              value={rule}
              onChange={(e) => setRule(e.target.value)}
              placeholder="e.g. You must speak in rhyme"
            />
          </div>
          <div>
            <label htmlFor="r-flip">Flipped version (optional — for Flip / Australia)</label>
            <input
              id="r-flip"
              value={flipText}
              onChange={(e) => setFlipText(e.target.value)}
              placeholder="e.g. You must never rhyme"
            />
          </div>
          <div>
            <label>Inner layer</label>
            <div className="row-wrap" role="group" aria-label="Inner layer type">
              <button
                type="button"
                className={`btn ${innerType === "prompt" ? "" : "secondary"}`}
                aria-pressed={innerType === "prompt"}
                onClick={() => setInnerType("prompt")}
              >
                Prompt
              </button>
              <button
                type="button"
                className={`btn ${innerType === "modifier" ? "" : "secondary"}`}
                aria-pressed={innerType === "modifier"}
                onClick={() => setInnerType("modifier")}
              >
                Modifier
              </button>
              <button
                type="button"
                className={`btn ${innerType === "gamechanger" ? "" : "secondary"}`}
                aria-pressed={innerType === "gamechanger"}
                onClick={() => setInnerType("gamechanger")}
              >
                Game-changer
              </button>
            </div>
          </div>
          {innerType === "gamechanger" ? (
            <>
              <div>
                <label>Game-changing modifier</label>
                <div className="row-wrap" role="group" aria-label="Game-changing modifier">
                  {([
                    ["flip", "Flip"],
                    ["clone", "Clone"],
                    ["swap", "Swap"],
                    ["left", "Left"],
                    ["australia", "Australia"],
                    ["freakyFriday", "Freaky Friday"],
                  ] as [GameChangingModifierId, string][]).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      className={`btn small ${modifierId === id ? "" : "secondary"}`}
                      aria-pressed={modifierId === id}
                      onClick={() => setModifierId(id)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label htmlFor="r-inner-note">Note for the host (optional)</label>
                <input
                  id="r-inner-note"
                  value={innerText}
                  onChange={(e) => setInnerText(e.target.value)}
                  placeholder="e.g. host picks the two players"
                />
              </div>
              <p className="muted" style={{ fontSize: "0.8rem" }}>
                When the wheel lands here (after the rule is taken), nothing attaches — the
                host moderates and applies this modifier from the run controls.
              </p>
            </>
          ) : (
            <div>
              <label htmlFor="r-inner-text">
                {innerType === "prompt" ? "Prompt (a one-off task)" : "Modifier (adverb/adjective)"}
              </label>
              <input
                id="r-inner-text"
                value={innerText}
                onChange={(e) => setInnerText(e.target.value)}
                placeholder={innerType === "prompt" ? "e.g. Do your best robot dance" : "e.g. loudly"}
              />
            </div>
          )}
          <button
            className="btn"
            type="submit"
            disabled={!rule.trim() || (innerType !== "gamechanger" && !innerText.trim())}
          >
            Add position
          </button>
        </form>
      </div>

      <div className="card stack">
        <h2>Positions ({positions.length})</h2>
        {positions.length === 0 && <p className="muted">No positions yet. Add some above.</p>}
        {positions.map((p, i) => (
          <div key={p.id} className="list-item">
            <div className="row-wrap">
              <span className="pill">#{i + 1}</span>
              <span style={{ flex: 1, fontWeight: 600 }}>{p.rule}</span>
              <button className="btn danger small" onClick={() => removePosition(p.id)}>Delete</button>
            </div>
            <div className="muted" style={{ fontSize: "0.8rem" }}>
              {p.innerType === "gamechanger"
                ? <>Game-changer: <strong>{p.modifierId}</strong>{p.innerText ? ` · ${p.innerText}` : ""}</>
                : <>{p.innerType === "prompt" ? "Prompt" : "Modifier"}: {p.innerText}</>}
              {p.flipText && <> · Flip: {p.flipText}</>}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
