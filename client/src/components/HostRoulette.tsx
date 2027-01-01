import { useState } from "react";
import type { Player, RouletteView, RouletteCard, RouletteHolder } from "@jackpardy/shared";
import { useSession } from "../useSession.js";

/**
 * Host's RuLEEtte control panel — the single place for ALL run controls.
 *
 * Sections:
 *  - Contestants: per-player unlock-to-spin, ±1 / Set… scoring, and a live card read-out.
 *  - Golden Rule: the session-wide board rule (set/clear/flip).
 *  - Host seat: the host's own cards (the host is a card-holder too).
 *  - Game End toggle.
 *  - Mechanics: the six game-changing modifiers (LEFT, CLONE, FLIP, SWAP, AUSTRALIA,
 *    FREAKY FRIDAY) + transfer + shred — all host-triggered, engine-executed.
 *
 * Points are ±1 (host adjudicates). Card text / flip text is authored by the host.
 */
export function HostRoulette({
  session,
  game,
  players,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  players: Player[];
  hostToken: string;
}) {
  const [error, setError] = useState<string | null>(null);

  const activeId = game.activePlayerId;
  const gameOver = game.phase === "gameover";
  const armed = !!game.gameEndArmed;
  const allSpent = game.slots.length > 0 && game.slots.every((s) => s.state === "spent");

  const cardsById = new Map(game.players.map((p) => [p.id, p.cards]));

  async function run(p: Promise<{ ok: boolean; message?: string }>) {
    setError(null);
    const res = await p;
    if (!res.ok) setError(res.message ?? "Action failed");
  }
  const unlock = (playerId: string | null) => run(session.rouletteUnlock(hostToken, playerId));
  const adjust = (playerId: string, delta: number) => run(session.adjustScore(hostToken, playerId, delta));
  async function setExact(p: Player) {
    const v = prompt(`Set ${p.name}'s score to:`, String(p.score));
    if (v === null || Number.isNaN(Number(v))) return;
    await run(session.setScore(hostToken, p.id, Number(v)));
  }
  const toggleArm = () => run(session.rouletteArmGameEnd(hostToken, !armed));

  return (
    <div className="card stack">
      <div className="row">
        <h2 style={{ margin: 0 }}>RuLEEtte — run controls</h2>
        <div className="spacer" />
        {game.australiaActive && <span className="pill">🇦🇺 Australia</span>}
        <span className={`pill ${gameOver ? "" : "live"}`}>
          {gameOver ? "Game over" : `Phase: ${game.phase}`}
        </span>
      </div>
      {error && <div className="error">{error}</div>}

      {gameOver && (
        <p className="muted">
          The wheel landed on <strong>Game End</strong>. Award any final points below,
          then end the game to show the scoreboard.
        </p>
      )}

      {/* Player-submitted accusations awaiting adjudication — surfaced at the top. */}
      <AccusationQueue session={session} game={game} hostToken={hostToken} setError={setError} />

      {/* Turn gating header. */}
      {!gameOver && (
        <div className="row">
          <strong>Contestants</strong>
          <div className="spacer" />
          <button className="btn secondary small" onClick={() => unlock(null)} disabled={activeId === null}>
            Lock all
          </button>
        </div>
      )}

      {players.length === 0 && <p className="muted">No players have joined yet.</p>}

      {/* Per-contestant block. */}
      <div className="stack">
        {players.map((p) => {
          const isActive = p.id === activeId;
          const cards = cardsById.get(p.id) ?? [];
          return (
            <div
              key={p.id}
              className="list-item"
              style={isActive ? { outline: "2px solid var(--gold)", borderRadius: "var(--radius)" } : undefined}
            >
              <div className="row-wrap" style={{ alignItems: "center" }}>
                <span className={`status-dot ${p.connected ? "on" : "off"}`} />
                <span style={{ fontWeight: 600 }}>{p.name}</span>
                {isActive && <span className="pill live">their turn</span>}
                <span className="pill gold">{p.score} pts</span>
              </div>
              <div className="row-wrap" style={{ marginTop: 6, alignItems: "center" }}>
                {!gameOver && (
                  <button
                    className={`btn small ${isActive ? "" : "secondary"}`}
                    onClick={() => unlock(p.id)}
                    disabled={isActive}
                  >
                    {isActive ? "Unlocked" : "Unlock to spin"}
                  </button>
                )}
                <button className="btn small" onClick={() => adjust(p.id, 1)}>+1</button>
                <button className="btn danger small" onClick={() => adjust(p.id, -1)}>-1</button>
                <button className="btn secondary small" onClick={() => setExact(p)}>Set…</button>
              </div>
              <CardStrip cards={cards} />
            </div>
          );
        })}
      </div>

      {/* Host seat: cards + spin-as-contestant (the host holds rules, earns no score).
          Naming + Golden Rule are set pre-start and tucked into "Game settings" below. */}
      <HostSeat session={session} game={game} hostToken={hostToken} />

      {/* Game End toggle. */}
      {!gameOver && (
        <div className="row-wrap" style={{ alignItems: "center" }}>
          <button
            type="button"
            className={`btn small ${armed ? "" : "secondary"}`}
            onClick={toggleArm}
            disabled={allSpent}
            aria-pressed={armed}
          >
            {armed ? "Game End: ON" : "Game End: OFF"}
          </button>
          <span className="muted" style={{ fontSize: "0.8rem" }}>
            {allSpent
              ? "Every position is used up — Game End is armed automatically (can't be turned off)."
              : armed
                ? "Landing on a used-up position (its Game End core) will end the game."
                : "The game can't end yet. Turn on once some positions are used up so the wheel can land on their Game End core."}
          </span>
        </div>
      )}

      {/* Mechanics. */}
      <Mechanics session={session} game={game} players={players} hostToken={hostToken} setError={setError} />

      {/* Game settings (host name + Golden Rule) — usually set pre-start, so collapsed
          here to keep the live panel uncluttered. */}
      <details style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
        <summary className="muted" style={{ cursor: "pointer" }}>Game settings (name · Golden Rule)</summary>
        <div className="stack" style={{ marginTop: 8 }}>
          <HostNameField session={session} game={game} hostToken={hostToken} />
          <GoldenRule session={session} game={game} hostToken={hostToken} />
        </div>
      </details>

      {/* Activity log. */}
      <EventLog events={game.events} />
    </div>
  );
}

/** Player-submitted accusations the host adjudicates (valid → +1 accuser, false → -1). */
function AccusationQueue({
  session,
  game,
  hostToken,
  setError,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  hostToken: string;
  setError: (m: string | null) => void;
}) {
  const queue = game.pendingAccusations;
  if (queue.length === 0) return null;

  async function resolve(id: string, valid: boolean) {
    setError(null);
    const r = await session.rouletteResolveAccusation(hostToken, id, valid);
    if (!r.ok) setError(r.message);
  }

  return (
    <div className="stack" style={{ border: "2px solid var(--gold)", borderRadius: "var(--radius)", padding: 10 }}>
      <strong>Accusations to judge ({queue.length})</strong>
      {queue.map((a) => (
        <div key={a.id} className="list-item">
          <div className="row-wrap" style={{ alignItems: "center" }}>
            <span>
              <strong>{a.accuserName}</strong> accuses <strong>{a.accusedName}</strong> of breaking
              {" "}“{a.ruleText}”
            </span>
          </div>
          <div className="row-wrap" style={{ marginTop: 6 }}>
            <button className="btn small" onClick={() => resolve(a.id, true)}>
              Valid (+1 {a.accuserName})
            </button>
            <button className="btn danger small" onClick={() => resolve(a.id, false)}>
              False (-1 {a.accuserName})
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The host's activity log (most recent first). */
function EventLog({ events }: { events: RouletteView["events"] }) {
  if (events.length === 0) return null;
  const recent = [...events].reverse();
  return (
    <details style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
      <summary className="muted" style={{ cursor: "pointer" }}>Activity log ({events.length})</summary>
      <div className="stack" style={{ marginTop: 8, gap: 2, maxHeight: 220, overflowY: "auto" }}>
        {recent.map((e) => (
          <div key={e.id} className="muted" style={{ fontSize: "0.8rem" }}>
            {e.text}
          </div>
        ))}
      </div>
    </details>
  );
}

/** The host's name input (shared by the pre-start panel and the in-game spoiler). */
function HostNameField({
  session,
  game,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  hostToken: string;
}) {
  const [name, setName] = useState(game.hostName);
  const dirty = name.trim() !== game.hostName && name.trim().length > 0;
  const save = () => { if (dirty) void session.rouletteSetHostName(hostToken, name.trim()); };
  return (
    <div className="row-wrap">
      <label style={{ margin: 0 }}>Host name</label>
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") save(); }}
        placeholder="Host"
        style={{ width: "auto" }}
      />
      <button className="btn small" onClick={save} disabled={!dirty}>Save name</button>
    </div>
  );
}

/** A row of rule/modifier card chips styled like the /board nameplates. */
function CardStrip({ cards }: { cards: RouletteCard[] }) {
  return (
    <div className="roulette-theme" style={{ marginTop: 6 }}>
      <div className="roulette-cards">
        {cards.length === 0 ? (
          <span className="roulette-card" style={{ opacity: 0.7 }}>No rules yet</span>
        ) : (
          cards.map((c) => (
            <span key={c.id} className={`roulette-card ${c.kind} ${c.isFlipped ? "flipped" : ""} ${c.isHostRule ? "host-rule" : ""}`}>
              {c.text}
              {c.isFlipped && <span title="flipped"> ⇅</span>}
            </span>
          ))
        )}
      </div>
    </div>
  );
}

/**
 * The host's own seat: they name themselves here, and hold cards (no score). The
 * "Host the show" rule is golden. It's secretly swappable like any card — if it lands
 * on a player the role change is handled physically, no code change needed.
 */
function HostSeat({
  session,
  game,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  hostToken: string;
}) {
  const [err, setErr] = useState<string | null>(null);
  // Two-step spin: arm first, then the confirm button (dimmed until armed) fires it.
  const [armed, setArmed] = useState(false);
  const gameOver = game.phase === "gameover";

  async function spin() {
    if (!armed) return;
    setErr(null);
    setArmed(false);
    const r = await session.rouletteHostSpin(hostToken);
    if (!r.ok) setErr(r.message);
  }

  return (
    <div className="list-item">
      <div className="row-wrap" style={{ alignItems: "center" }}>
        <span style={{ fontWeight: 600 }}>{game.hostName} (you)</span>
        <span className="muted" style={{ fontSize: "0.8rem" }}>host — holds rules, earns no score</span>
        <div className="spacer" />
        <button
          type="button"
          className={`btn small ${armed ? "" : "secondary"}`}
          onClick={() => setArmed((a) => !a)}
          disabled={gameOver}
          aria-pressed={armed}
        >
          Spin as contestant
        </button>
        <button
          type="button"
          className="btn small"
          onClick={spin}
          disabled={!armed || gameOver}
          title={armed ? "" : "Select “Spin as contestant” first"}
        >
          Confirm spin
        </button>
      </div>
      {armed && (
        <span className="muted" style={{ fontSize: "0.8rem" }}>
          You'll pick up whatever rule the wheel lands on. Press “Confirm spin”.
        </span>
      )}
      {err && <div className="error">{err}</div>}
      <CardStrip cards={game.hostCards} />
    </div>
  );
}

/**
 * Pre-start setup shown in the lobby while players join: the host can set their name
 * and the Golden Rule up front so the game starts smoothly. (Requires the RuLEEtte
 * mode to already be loaded, which it is once the host picks RuLEEtte.)
 */
export function RoulettePrestart({
  session,
  game,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  hostToken: string;
}) {
  return (
    <div className="card stack">
      <h2 style={{ margin: 0 }}>RuLEEtte setup</h2>
      <p className="muted" style={{ fontSize: "0.85rem" }}>
        Set your name and the Golden Rule now while players join. The wheel is loaded
        ({game.slots.length} positions). Press “Start game” above when everyone's in.
      </p>
      <HostNameField session={session} game={game} hostToken={hostToken} />
      <GoldenRule session={session} game={game} hostToken={hostToken} />
    </div>
  );
}

/** The session-wide Golden Rule: set text (+ optional flip text), clear, or flip. */
function GoldenRule({
  session,
  game,
  hostToken,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  hostToken: string;
}) {
  const g = game.goldenRule;
  const [text, setText] = useState("");
  const [flip, setFlip] = useState("");

  async function save() {
    await session.rouletteSetGoldenRule(hostToken, text.trim() || null, flip.trim() || undefined);
    setText("");
    setFlip("");
  }

  return (
    <div className="stack" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
      <strong>Golden Rule (applies to everyone)</strong>
      {g.text ? (
        <div className="roulette-theme">
          <div className="roulette-cards">
            <span className="roulette-card rule">
              {g.text}{g.isFlipped && <span title="flipped"> ⇅</span>}
            </span>
          </div>
        </div>
      ) : (
        <span className="muted">No Golden Rule set.</span>
      )}
      <div className="row-wrap">
        <input placeholder="Golden Rule text" value={text} onChange={(e) => setText(e.target.value)} />
        <input placeholder="Flipped version (optional)" value={flip} onChange={(e) => setFlip(e.target.value)} />
        <button className="btn small" onClick={save} disabled={!text.trim()}>
          {g.text ? "Replace" : "Set"}
        </button>
        {g.text && (
          <button
            className="btn secondary small"
            onClick={() => session.rouletteSetGoldenRule(hostToken, null)}
          >
            Clear
          </button>
        )}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Mechanics — the six game-changing modifiers + transfer + shred.
// ---------------------------------------------------------------------------

type ModId = "transfer" | "swap" | "clone" | "flip" | "left" | "australia" | "freakyFriday" | "shred";

function Mechanics({
  session,
  game,
  players,
  hostToken,
  setError,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  players: Player[];
  hostToken: string;
  setError: (m: string | null) => void;
}) {
  const [active, setActive] = useState<ModId | null>(null);

  const TABS: { id: ModId; label: string }[] = [
    // Overlapping mechanics (also delegable) first, in the delegate-bar order…
    { id: "transfer", label: "Give" },
    { id: "swap", label: "Swap" },
    { id: "clone", label: "Clone" },
    { id: "flip", label: "Flip" },
    { id: "shred", label: "Shred" },
    // …then the direct-only mechanics.
    { id: "left", label: "Left" },
    { id: "freakyFriday", label: "Freaky Friday" },
    { id: "australia", label: "Australia" },
  ];

  return (
    <div className="stack" style={{ borderTop: "1px solid var(--border)", paddingTop: 12 }}>
      <strong>Mechanics</strong>

      {/* Delegate a mechanic to a player (they choose the rules on their phone). */}
      <DelegateFlow session={session} game={game} players={players} hostToken={hostToken} setError={setError} />

      <span className="muted" style={{ fontSize: "0.8rem" }}>Or apply a mechanic directly:</span>
      <div className="row-wrap">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`btn small ${active === t.id ? "" : "secondary"}`}
            onClick={() => { setActive(active === t.id ? null : t.id); setError(null); }}
          >
            {t.label}
          </button>
        ))}
      </div>

      {active === "transfer" && (
        <GiveSwapFlow mode="give" session={session} game={game} players={players} hostToken={hostToken} setError={setError} />
      )}
      {active === "swap" && (
        <GiveSwapFlow mode="swap" session={session} game={game} players={players} hostToken={hostToken} setError={setError} />
      )}
      {active === "clone" && (
        <GiveSwapFlow mode="clone" session={session} game={game} players={players} hostToken={hostToken} setError={setError} />
      )}
      {active === "flip" && (
        <FlipFlow session={session} game={game} players={players} hostToken={hostToken} setError={setError} />
      )}
      {active === "left" && (
        <LeftFlow session={session} game={game} hostToken={hostToken} setError={setError} />
      )}
      {active === "freakyFriday" && (
        <FreakyFridayFlow session={session} players={players} hostToken={hostToken} setError={setError} />
      )}
      {active === "australia" && (
        <div className="stack" style={{ gap: 6 }}>
          <p className="muted" style={{ margin: 0 }}>
            Flips every in-play rule to its inverse and keeps an Australian accent on for
            the rest of the session. {game.australiaActive && "Already active — re-running re-flips any new rules."}
          </p>
          <button
            className="btn small"
            onClick={async () => {
              if (!confirm("Trigger AUSTRALIA — flip every rule in play?")) return;
              setError(null);
              const r = await session.rouletteAustralia(hostToken);
              if (!r.ok) setError(r.message);
            }}
          >
            Trigger Australia
          </button>
        </div>
      )}
      {active === "shred" && (
        <FlipFlow shred session={session} game={game} players={players} hostToken={hostToken} setError={setError} />
      )}
    </div>
  );
}

/**
 * Delegate a mechanic to a player: the host picks the mechanic + participants; the
 * assigned player then chooses the actual rule(s) on their phone. One task at a time.
 */
function DelegateFlow({
  session,
  game,
  players,
  hostToken,
  setError,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  players: Player[];
  hostToken: string;
  setError: (m: string | null) => void;
}) {
  type DelegateKind = "give" | "swap" | "clone" | "flip" | "shred";
  const [kind, setKind] = useState<DelegateKind>("give");
  const [assigned, setAssigned] = useState<string | null>(null);
  const [other, setOther] = useState<string | null>(null);

  const task = game.delegatedTask;
  // flip + shred act on the player's own rules; the rest need a counterparty.
  const needsOther = kind !== "flip" && kind !== "shred";

  // Role labels per mechanic.
  const roles: Record<DelegateKind, { assigned: string; other: string }> = {
    give: { assigned: "Giver", other: "Receiver" },
    swap: { assigned: "Swapper (picks both cards)", other: "Swapee" },
    clone: { assigned: "Source (picks a card to copy)", other: "Copy onto" },
    flip: { assigned: "Flips one of their own rules", other: "" },
    shred: { assigned: "Shreds one of their own rules", other: "" },
  };

  async function assign() {
    if (!assigned || (needsOther && !other)) return;
    setError(null);
    const res = await session.rouletteAssignTask(hostToken, kind, assigned, needsOther ? other! : undefined);
    if (res.ok) { setAssigned(null); setOther(null); }
    else setError(res.message);
  }

  // A task is already in flight: show its status + a cancel.
  if (task) {
    const label =
      task.kind === "swap" ? `swap with ${task.otherName}` :
      task.kind === "give" ? `give a rule to ${task.otherName}` :
      task.kind === "clone" ? `clone a rule onto ${task.otherName}` :
      task.kind === "shred" ? "shred one of their rules" :
      "flip one of their rules";
    return (
      <div className="stack" style={{ border: "2px solid var(--gold)", borderRadius: "var(--radius)", padding: 10 }}>
        <strong>Waiting on {task.assignedPlayerName}…</strong>
        <span className="muted" style={{ fontSize: "0.85rem" }}>
          {task.assignedPlayerName} is choosing on their phone ({label}).
        </span>
        <div className="row-wrap">
          <button className="btn secondary small" onClick={() => session.rouletteCancelTask(hostToken)}>
            Cancel task
          </button>
        </div>
      </div>
    );
  }

  const others = players.filter((p) => p.id !== assigned);

  return (
    <div className="stack" style={{ border: "1px dashed var(--border)", borderRadius: "var(--radius)", padding: 10 }}>
      <strong>Delegate to a player</strong>
      <span className="muted" style={{ fontSize: "0.8rem" }}>
        Pick who acts; they choose the rule(s) on their phone.
      </span>
      <div className="row-wrap">
        {(["give", "swap", "clone", "flip", "shred"] as const).map((k) => (
          <button
            key={k}
            className={`btn small ${kind === k ? "" : "secondary"}`}
            onClick={() => { setKind(k); if (k === "flip" || k === "shred") setOther(null); }}
          >
            {k[0].toUpperCase() + k.slice(1)}
          </button>
        ))}
      </div>
      <div className="stack" style={{ gap: 4 }}>
        <label style={{ margin: 0 }}>{roles[kind].assigned}</label>
        <div className="row-wrap">
          {players.map((p) => (
            <button
              key={p.id}
              className={`btn small ${assigned === p.id ? "" : "secondary"}`}
              onClick={() => { setAssigned(p.id); if (other === p.id) setOther(null); }}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>
      {needsOther && assigned && (
        <div className="stack" style={{ gap: 4 }}>
          <label style={{ margin: 0 }}>{roles[kind].other}</label>
          <div className="row-wrap">
            {others.map((p) => (
              <button
                key={p.id}
                className={`btn small ${other === p.id ? "" : "secondary"}`}
                onClick={() => setOther(p.id)}
              >
                {p.name}
              </button>
            ))}
            <button
              className={`btn small ${other === "host" ? "" : "secondary"}`}
              onClick={() => setOther("host")}
            >
              Host
            </button>
          </div>
        </div>
      )}
      <div className="row-wrap">
        <button className="btn small" onClick={assign} disabled={!assigned || (needsOther && !other)}>
          Send to {assigned ? players.find((p) => p.id === assigned)?.name : "player"}
        </button>
      </div>
    </div>
  );
}

/** A label + holder list (players + host + optional golden rule) as selectable buttons. */
function HolderButtons({
  label,
  game,
  players,
  includeGolden = true,
  selected,
  exclude,
  onPick,
}: {
  label: string;
  game: RouletteView;
  players: Player[];
  includeGolden?: boolean;
  selected: RouletteHolder | null;
  exclude?: RouletteHolder | null;
  onPick: (h: RouletteHolder) => void;
}) {
  const isSel = (h: RouletteHolder) => holderKey(selected) === holderKey(h);
  const isExcl = (h: RouletteHolder) => exclude != null && holderKey(exclude) === holderKey(h);
  const opts: { h: RouletteHolder; label: string; count: number }[] = [
    ...players.map((p) => ({
      h: { kind: "player", id: p.id } as RouletteHolder,
      label: p.name,
      count: game.players.find((v) => v.id === p.id)?.cards.length ?? 0,
    })),
    { h: { kind: "host" } as RouletteHolder, label: "Host", count: game.hostCards.length },
  ];
  if (includeGolden) {
    opts.push({ h: { kind: "golden" } as RouletteHolder, label: "Golden Rule", count: game.goldenRule.text ? 1 : 0 });
  }
  return (
    <div className="stack" style={{ gap: 4 }}>
      <label style={{ margin: 0 }}>{label}</label>
      <div className="row-wrap">
        {opts.filter((o) => !isExcl(o.h)).map((o) => (
          <button
            key={holderKey(o.h)}
            className={`btn small ${isSel(o.h) ? "" : "secondary"}`}
            onClick={() => onPick(o.h)}
          >
            {o.label} ({o.count})
          </button>
        ))}
      </div>
    </div>
  );
}

/** Card chips for a holder, as selectable buttons. */
function CardButtons({
  cards,
  selectedId,
  onPick,
  emptyText = "No cards.",
}: {
  cards: RouletteCard[];
  selectedId: string | null;
  onPick: (id: string) => void;
  emptyText?: string;
}) {
  if (cards.length === 0) return <span className="muted">{emptyText}</span>;
  return (
    <div className="roulette-theme">
      <div className="roulette-cards">
        {cards.map((c) => (
          <button
            key={c.id}
            type="button"
            className={`roulette-card ${c.kind} ${selectedId === c.id ? "selected" : ""}`}
            onClick={() => onPick(c.id)}
            aria-pressed={selectedId === c.id}
          >
            {c.text}{c.isFlipped && " ⇅"}
          </button>
        ))}
      </div>
    </div>
  );
}

function holderKey(h: RouletteHolder | null): string {
  if (!h) return "";
  return h.kind === "player" ? `player:${h.id}` : h.kind;
}
function cardsForHolder(game: RouletteView, h: RouletteHolder | null): RouletteCard[] {
  if (!h) return [];
  if (h.kind === "host") return game.hostCards;
  if (h.kind === "golden") return game.goldenRule.text ? [goldenAsCard(game)] : [];
  return game.players.find((p) => p.id === h.id)?.cards ?? [];
}
function goldenAsCard(game: RouletteView): RouletteCard {
  return { id: "golden", text: game.goldenRule.text ?? "", kind: "rule", isFlipped: game.goldenRule.isFlipped };
}

/** GIVE / SWAP / CLONE share a from → card → to → confirm shape. */
function GiveSwapFlow({
  mode,
  session,
  game,
  players,
  hostToken,
  setError,
}: {
  mode: "give" | "swap" | "clone";
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  players: Player[];
  hostToken: string;
  setError: (m: string | null) => void;
}) {
  const [from, setFrom] = useState<RouletteHolder | null>(null);
  const [fromCard, setFromCard] = useState<string | null>(null);
  const [to, setTo] = useState<RouletteHolder | null>(null);
  const [toCard, setToCard] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  // For golden holder, the card id server-side is the real id; map our "golden" sentinel.
  function realCardId(h: RouletteHolder | null, sentinel: string | null): string | null {
    if (!sentinel) return null;
    if (h?.kind === "golden") {
      // The golden card's real id isn't in the view; the server resolves it by slot, so
      // we pass a marker the server maps. Simpler: block golden as a card *source* unless
      // we can carry its id. We DO carry it via goldenAsCard → but id is "golden"; the
      // server's takeCard matches by id, so we must send the true id. The view doesn't
      // expose it, so golden is only a DESTINATION here (not a card source). Guarded below.
      return null;
    }
    return sentinel;
  }

  function reset() { setFrom(null); setFromCard(null); setTo(null); setToCard(null); }

  async function confirm() {
    setError(null); setOk(null);
    if (!from || !fromCard || !to) return;
    if (mode === "give") {
      const r = await session.rouletteTransferCard(hostToken, from, to, fromCard);
      if (r.ok) { setOk("Card given."); reset(); } else setError(r.message);
    } else if (mode === "clone") {
      const r = await session.rouletteClone(hostToken, from, fromCard, to);
      if (r.ok) { setOk("Card cloned."); reset(); } else setError(r.message);
    } else {
      if (!toCard) return;
      const r = await session.rouletteSwap(hostToken, from, fromCard, to, toCard);
      if (r.ok) { setOk("Cards swapped."); reset(); } else setError(r.message);
    }
  }

  const needToCard = mode === "swap";
  // Golden can't be a card source (its real id isn't exposed); only a destination.
  const canConfirm = !!from && !!fromCard && !!to && (!needToCard || !!toCard) && from.kind !== "golden";

  return (
    <div className="stack">
      {ok && <p className="muted">{ok}</p>}
      <HolderButtons label={mode === "swap" ? "Holder A" : "From"} game={game} players={players}
        includeGolden={false} selected={from} exclude={to}
        onPick={(h) => { setFrom(h); setFromCard(null); }} />
      {from && (
        <CardButtons cards={cardsForHolder(game, from)} selectedId={fromCard} onPick={setFromCard}
          emptyText="This holder has no cards." />
      )}
      {from && fromCard && (
        <HolderButtons label={mode === "swap" ? "Holder B" : mode === "clone" ? "Clone onto" : "Give to"}
          game={game} players={players} selected={to} exclude={from}
          onPick={(h) => { setTo(h); setToCard(null); }} />
      )}
      {from && fromCard && to && needToCard && (
        <CardButtons cards={cardsForHolder(game, to)} selectedId={toCard} onPick={setToCard}
          emptyText="Holder B has no cards to swap." />
      )}
      <div className="row-wrap">
        <button className="btn small" onClick={confirm} disabled={!canConfirm}>Confirm</button>
        <button className="btn secondary small" onClick={reset}>Clear</button>
      </div>
      {realCardId(from, fromCard) === null && from?.kind === "golden" && (
        <span className="muted">Pick a player or the host as the source.</span>
      )}
    </div>
  );
}

/** FLIP (and SHRED, sharing holder→card→confirm). */
function FlipFlow({
  shred = false,
  session,
  game,
  players,
  hostToken,
  setError,
}: {
  shred?: boolean;
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  players: Player[];
  hostToken: string;
  setError: (m: string | null) => void;
}) {
  const [holder, setHolder] = useState<RouletteHolder | null>(null);
  const [cardId, setCardId] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function confirm() {
    setError(null); setOk(null);
    if (!holder || !cardId) return;
    if (holder.kind === "golden") { setError("Pick a player or the host."); return; }
    const r = shred
      ? await session.rouletteShred(hostToken, holder, cardId)
      : await session.rouletteFlip(hostToken, holder, cardId);
    if (r.ok) { setOk(shred ? "Card shredded." : "Card flipped."); setHolder(null); setCardId(null); }
    else setError(r.message);
  }

  return (
    <div className="stack">
      {ok && <p className="muted">{ok}</p>}
      <HolderButtons label="Holder" game={game} players={players} includeGolden={false}
        selected={holder} onPick={(h) => { setHolder(h); setCardId(null); }} />
      {holder && <CardButtons cards={cardsForHolder(game, holder)} selectedId={cardId} onPick={setCardId} />}
      <div className="row-wrap">
        <button className="btn small" onClick={confirm} disabled={!holder || !cardId}>
          {shred ? "Shred" : "Flip"}
        </button>
      </div>
    </div>
  );
}

/** LEFT: one pick per player, then apply. */
function LeftFlow({
  session,
  game,
  hostToken,
  setError,
}: {
  session: ReturnType<typeof useSession>;
  game: RouletteView;
  hostToken: string;
  setError: (m: string | null) => void;
}) {
  const [picks, setPicks] = useState<Record<string, string | null>>({});
  const [ok, setOk] = useState<string | null>(null);

  // Players in the order the server keeps them (game.players is already ring-ordered).
  const ring = game.players;

  async function apply() {
    setError(null); setOk(null);
    const r = await session.rouletteLeft(hostToken, picks);
    if (r.ok) { setOk("Rules passed left."); setPicks({}); } else setError(r.message);
  }

  return (
    <div className="stack">
      <p className="muted" style={{ margin: 0 }}>
        Each player passes one card to the player on their left. Pick one card per player
        (or leave none to pass nothing).
      </p>
      {ok && <p className="muted">{ok}</p>}
      {ring.map((pv, i) => {
        const leftName = ring[(i + 1) % ring.length]?.name ?? "—";
        return (
          <div key={pv.id} className="stack" style={{ gap: 4 }}>
            <label style={{ margin: 0 }}>{pv.name} → {leftName}</label>
            <div className="roulette-theme">
              <div className="roulette-cards">
                <button
                  type="button"
                  className={`btn small ${picks[pv.id] == null ? "" : "secondary"}`}
                  onClick={() => setPicks({ ...picks, [pv.id]: null })}
                >
                  Pass nothing
                </button>
                {pv.cards.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={`roulette-card ${c.kind} ${picks[pv.id] === c.id ? "selected" : ""}`}
                    onClick={() => setPicks({ ...picks, [pv.id]: c.id })}
                    aria-pressed={picks[pv.id] === c.id}
                  >
                    {c.text}
                  </button>
                ))}
              </div>
            </div>
          </div>
        );
      })}
      <div className="row-wrap">
        <button className="btn small" onClick={apply} disabled={ring.length < 2}>Pass left</button>
      </div>
    </div>
  );
}

/** FREAKY FRIDAY: pick two players, swap entire rule sets. */
function FreakyFridayFlow({
  session,
  players,
  hostToken,
  setError,
}: {
  session: ReturnType<typeof useSession>;
  players: Player[];
  hostToken: string;
  setError: (m: string | null) => void;
}) {
  const [a, setA] = useState<string | null>(null);
  const [b, setB] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  async function apply() {
    setError(null); setOk(null);
    if (!a || !b) return;
    const r = await session.rouletteFreakyFriday(hostToken, a, b);
    if (r.ok) { setOk("Rule sets swapped."); setA(null); setB(null); } else setError(r.message);
  }

  return (
    <div className="stack">
      {ok && <p className="muted">{ok}</p>}
      <div className="stack" style={{ gap: 4 }}>
        <label style={{ margin: 0 }}>Player A</label>
        <div className="row-wrap">
          {players.map((p) => (
            <button key={p.id} className={`btn small ${a === p.id ? "" : "secondary"}`}
              onClick={() => { setA(p.id); if (b === p.id) setB(null); }}>{p.name}</button>
          ))}
        </div>
      </div>
      <div className="stack" style={{ gap: 4 }}>
        <label style={{ margin: 0 }}>Player B</label>
        <div className="row-wrap">
          {players.filter((p) => p.id !== a).map((p) => (
            <button key={p.id} className={`btn small ${b === p.id ? "" : "secondary"}`}
              onClick={() => setB(p.id)}>{p.name}</button>
          ))}
        </div>
      </div>
      <div className="row-wrap">
        <button className="btn small" onClick={apply} disabled={!a || !b}>Swap rule sets</button>
      </div>
    </div>
  );
}
