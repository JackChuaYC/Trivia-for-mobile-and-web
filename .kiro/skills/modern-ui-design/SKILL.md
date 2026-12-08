---
name: modern-ui-design
description: Upgrades Jackpardy's React, HTML, and plain CSS UI to a modern, tactile game-show aesthetic across mobile player screens and desktop/TV host screens. Use when redesigning pages, styling components, updating styles.css or index.html, building new game views (buzzer, board, clues, Daily Double, Final Jackpardy), or polishing layout, typography, colors, motion, and accessibility.
version: "1.0.0"
compatibility: Kiro
metadata:
  category: frontend-design
  project: jackpardy
---

# Jackpardy Modern UI Design Skill

Follow this workflow whenever improving or creating UI in `client/`. This skill respects the project's locked steering rule in `.kiro/steering/project.md`: **use plain modern CSS (no Tailwind, MUI, or CSS frameworks)** so fundamentals stay clear and readable.

## Design Direction: "Modern Studio Broadcast"

Move Jackpardy away from flat default dark-mode wireframes (`#0f172a` + `#2563eb` + nested bordered boxes) toward a **sleek, high-contrast trivia-show interface**:

- **Depth & atmosphere:** Deep studio midnight canvas with subtle radial stage-light gradients, layered translucent surfaces, and soft specular borders (`rgba(255, 255, 255, 0.08)`–`0.14`) instead of heavy 1px `#475569` lines everywhere.
- **Game-show palette with restraint:** Rich royal-indigo primary accents paired with luminous gold (`#fbbf24` / `#f59e0b`) reserved strictly for scores, point values, Daily Doubles, and winning/highlight moments.
- **Expressive typography:** Pair a bold geometric/condensed display font for brand marks, category headers, room codes, and big point values with a clean humanist sans-serif for clues, forms, and controls. Always use `font-variant-numeric: tabular-nums` for scores, timers, and board values.
- **Dual-context ergonomics:**
  - **Player screens (`PlayerApp.tsx`):** Mobile-first thumb-zone controls, minimum `44px` tap targets, safe-area padding, crisp feedback on press, and uncluttered single-column focus.
  - **Host & Board screens (`HostSession.tsx`, `Library.tsx`, `Boards.tsx`, `BoardEditor.tsx`):** Clear visual hierarchy, roomy scannable lists without card-inside-card clutter, and TV/projector-legible board grids and room codes.

> Load [references/design-system.md](references/design-system.md) before editing `client/src/styles.css` or `client/index.html` for the full CSS token set, typography setup, and component recipes.

## Step-by-Step Workflow

1. **Audit before editing**
   - Read `client/index.html`, `client/src/styles.css`, and the target component(s) in `client/src/components/`.
   - Preserve all existing routes, Socket.IO behavior, API calls, and the discreet host entrance (`.logo-mark` in `PlayerApp.tsx` must stay unmarked as "Host").
   - Never expose clue `answer` fields on any player-facing view.

2. **Establish or reuse tokens first**
   - Define colors, elevation, radii, spacing, typography, and motion variables in `:root` inside `client/src/styles.css` (see [references/design-system.md](references/design-system.md)).
   - Eliminate ad-hoc inline `style={{ ... }}` layout/color overrides in TSX components by moving them into clean semantic CSS classes.
   - Keep `styles.css` neatly sectioned (or split into imported plain CSS files like `tokens.css`, `base.css`, `components.css`, `board.css` if it grows past ~350 lines).

3. **Upgrade HTML semantics & accessibility**
   - Use `<button type="button">` instead of clickable `<div>` elements (for example, board cells in `BoardEditor.tsx`).
   - Pair every `<label htmlFor="...">` with a matching input `id`.
   - Style `:focus-visible` with a high-contrast outer ring on all interactive controls.
   - Keep text contrast at WCAG AA or higher (`>= 4.5:1` for body text, `>= 3:1` for large display values).
   - Wrap non-essential animations in `@media (prefers-reduced-motion: reduce)` fallbacks.

4. **Replace rough prototype patterns**
   - **Avoid nested cards:** Inside a `.card`, render list items as lightweight `.list-row` items with subtle hover states and hairlines rather than wrapping each row in another `.card`.
   - **Replace browser dialogs over time:** Prefer an accessible `<dialog>` or overlay modal component over `window.prompt()` / `window.confirm()` when editing scores, adding columns, or picking questions (`QuestionPicker` in `BoardEditor.tsx` should feel like a focused modal/drawer rather than appending below the board).
   - **Modernize controls:** Use smooth transitions (`150ms–200ms cubic-bezier(0.2, 0.8, 0.2, 1)`), subtle `:hover` lift/brightness, tactile `:active` press (`transform: translateY(1px)` or `scale(0.98)`), and clear `:disabled` states.

5. **Verify across viewports and build**
   - Run `npm run build` (or `npm --workspace=client run build`) to ensure TypeScript and Vite compile cleanly.
   - Check both **mobile (`375px–430px`)** for player flows and **desktop/widescreen (`1280px+`)** for host dashboard and board grid—confirm zero horizontal overflow on phone screens and readable columns on boards.

## Guardrails

- **No CSS frameworks or icon bloat:** Stick to plain modern CSS (`:has()`, `clamp()`, `color-mix()`, CSS Grid, `subgrid`, `@layer`, native `<dialog>`). Use crisp inline SVGs sparingly where icons genuinely clarify actions.
- **No unnecessary dependencies:** Do not add npm packages unless explicitly requested (web fonts via `<link>` in `client/index.html` with solid system fallbacks are fine).
- **Keep learning readability high:** Write clear, idiomatic CSS with brief comments explaining *why* a layout or visual technique is used.
