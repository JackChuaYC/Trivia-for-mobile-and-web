# Jackpardy Modern Design System Reference

Concrete tokens, patterns, and screen-by-screen guidance for upgrading `client/index.html`, `client/src/styles.css`, and `client/src/components/*.tsx` using **plain modern CSS**.

---

## 1. `client/index.html` Enhancements

Add a matching `theme-color` (for mobile browser chrome) and a display + UI font pairing with graceful system fallbacks:

```html
<meta name="theme-color" content="#070b18" />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link
  href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Outfit:wght@700;800;900&display=swap"
  rel="stylesheet"
/>
```

*(Note: Keep system fallbacks in `--font-sans` and `--font-display` so LAN-only offline play still looks crisp without internet access.)*

---

## 2. Core CSS Design Tokens (`:root`)

Replace flat slate colors with layered deep-indigo studio tones, subtle glass borders, and semantic status tokens:

```css
:root {
  /* Layered studio surfaces */
  --bg: #070b18;
  --bg-glow: radial-gradient(circle at 50% -10%, rgba(59, 130, 246, 0.22), transparent 55%),
             radial-gradient(circle at 85% 95%, rgba(245, 158, 11, 0.10), transparent 45%);
  --surface: rgba(17, 25, 46, 0.85);
  --surface-solid: #11192e;
  --surface-2: rgba(30, 41, 74, 0.72);
  --surface-hover: rgba(45, 62, 108, 0.75);

  /* Crisp, low-noise hairline borders */
  --border: rgba(148, 163, 184, 0.16);
  --border-strong: rgba(148, 163, 184, 0.30);

  /* Text hierarchy */
  --text: #f1f5f9;
  --text-muted: #94a3b8;
  --text-subtle: #64748b;

  /* Brand & game-show accents */
  --accent: #3b82f6;
  --accent-strong: #2563eb;
  --accent-glow: rgba(59, 130, 246, 0.38);
  --gold: #fbbf24;
  --gold-soft: rgba(251, 191, 36, 0.16);
  --danger: #ef4444;
  --danger-soft: rgba(239, 68, 68, 0.16);
  --success: #22c55e;
  --success-soft: rgba(34, 197, 94, 0.16);

  /* Typography */
  --font-sans: "Inter", system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-display: "Outfit", "Inter", system-ui, sans-serif;

  /* Spacing, radii & elevation */
  --space: 8px;
  --radius-sm: 8px;
  --radius: 14px;
  --radius-lg: 20px;
  --shadow-sm: 0 2px 8px rgba(0, 0, 0, 0.25);
  --shadow-md: 0 12px 32px rgba(0, 0, 0, 0.42);
  --shadow-glow: 0 0 24px var(--accent-glow);

  /* Motion */
  --ease: cubic-bezier(0.2, 0.8, 0.2, 1);
  --dur-fast: 150ms;
  --dur: 220ms;
}
```

---

## 3. Component & Visual Polish Patterns

### Surfaces & Cards
- Apply `background: var(--surface); backdrop-filter: blur(12px); border: 1px solid var(--border); box-shadow: var(--shadow-sm);` to top-level `.card` panels.
- Use an inner highlight (`box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.06), var(--shadow-sm);`) for subtle modern depth.
- **Do not nest `.card` inside `.card`.** For items inside a panel (players, boards, categories, questions), create a `.list-item` class with a subtle surface (`rgba(255, 255, 255, 0.03)`), rounded corners (`var(--radius-sm)`), and a clean hover tint.

### Buttons & Inputs
- Minimum height `44px` on primary/mobile buttons and form inputs.
- Primary `.btn`: subtle vertical gradient (`linear-gradient(180deg, #3b82f6, #2563eb)`), inner top sheen, smooth `transition: transform var(--dur-fast) var(--ease), background var(--dur-fast) var(--ease), box-shadow var(--dur-fast) var(--ease)`.
- Hover: slight brightness/shadow boost. Active: `transform: translateY(1px) scale(0.99)`.
- Focus: `:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }`.
- Inputs: smooth border highlight + soft focus halo (`box-shadow: 0 0 0 3px var(--accent-glow)`).

### Segmented Navigation Tabs (Host App)
- Replace detached bordered `.tab` buttons with a sleek pill/segmented `.tabs` bar:
  - Container with `background: var(--surface)`, `padding: 4px`, `border-radius: 12px`, `border: 1px solid var(--border)`, `width: fit-content`.
  - Active tab fills smoothly with `var(--accent-strong)` + soft shadow; inactive tabs use transparent background and `var(--text-muted)`.

### Jeopardy Board Grid (`BoardEditor.tsx` & future live board)
- Style like a modern studio board rather than an admin spreadsheet:
  - Wrap `.board-grid` in a horizontal scroll container on narrow screens (`overflow-x: auto; padding-bottom: 8px;`) with `min-width` per column (`minmax(140px, 1fr)`).
  - **`.board-head`:** Display font, uppercase, subtle royal-blue gradient (`linear-gradient(180deg, #1d4ed8, #1e3a8a)`), centered vertically (`min-height: 56px`), subtle inner sheen.
  - **`.board-cell` (as `<button>`):** Rich deep-blue tile (`linear-gradient(180deg, #172554, #0f1c42)`), `min-height: 92px`, prominent gold `.val` (`font-family: var(--font-display)`, `font-size: clamp(1.1rem, 2vw, 1.5rem)`, `font-variant-numeric: tabular-nums`), subtle hover lift (`transform: translateY(-2px)`, border glows gold/blue).
  - **`.board-cell.empty`:** Quiet dashed glass slot that highlights cleanly on hover (`+ $100`).
  - **Daily Double badge (`.pill.dd`):** Warm gold gradient or `var(--gold-soft)` background with `var(--gold)` border and text.

### Screen-Specific Priorities

| Screen | File | Key Modern Upgrades |
|---|---|---|
| **Player Join** | `PlayerApp.tsx` | Centered stage backdrop; refined `.logo-mark` with subtle glow (keep it discreet — no "Host" text); oversized centered uppercase room-code input (`font-family: var(--font-display)`, `font-size: 1.5rem`, `letter-spacing: 0.35em`); full-width mobile submit button; live connection indicator dot. |
| **Player Lobby** | `PlayerApp.tsx` | Hero `.score-card` with radial accent gradient, `tabular-nums` big gold score, player name + team pill; tactile chip-style `.team-option` cards with checkmark/active ring; clean grouped roster using `.list-item` rows and online/offline status dots instead of plain gray pills. |
| **Host Login** | `Login.tsx` | Centered studio card matching the player join aesthetic with clear error banner and clean focus states. |
| **Host Session** | `HostSession.tsx` | Big, projector-ready room code display (`clamp(2.5rem, 5vw, 4rem)`, `var(--font-display)`), crisp framed QR card with clear contrast, status badge (`Lobby Open` vs `Live`), and tidy player control rows with compact score stepper buttons (`-100`, `+100`, `Set`). |
| **Library & Boards** | `Library.tsx`, `Boards.tsx`, `BoardEditor.tsx` | Replace nested `.card` lists with `.list-item`; highlight selected category with a left accent bar + tinted fill; render `QuestionPicker` as a proper centered overlay modal (native `<dialog>` or backdrop modal) with search/filter friendliness; convert board cells from `<div>` to `<button type="button">`. |

---

## 4. Accessibility & Reduced Motion

Always include at the bottom of `styles.css`:

```css
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
```
