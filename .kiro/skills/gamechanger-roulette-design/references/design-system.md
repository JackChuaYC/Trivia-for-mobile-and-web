# Roulette Visual System — Classic Colorful Studio

## Art direction
Create a playful, brightly lit, graphic stage inspired by classic Game Changer's exuberant visual language. **These are original proposed tokens, not an assertion of official show brand values.** Prioritize bold primary/secondary color blocking, lively contrast, thick dark ink outlines, radial and diagonal shapes, and oversized theatrical type. Keep the visual vocabulary consistent across wheel, contestants, and overlays.

## Feature-scoped CSS tokens
Current direction: a **retro-70s warm palette** (user-chosen) — dusty teal base with
layered mustard / burnt-orange / terracotta / maroon bands and ink outlines. Original
tokens, not official show brand values.
```css
.roulette-theme {
  --r-ink: #2a1a14;        /* warm dark ink for outlines/text */
  --r-cream: #fff3dc;      /* light tile / plaque fill */
  --r-white: #fffaf0;
  --r-yellow: #e8b84b;     /* mustard */
  --r-orange: #e07a3f;     /* burnt orange */
  --r-red: #c2402f;        /* terracotta red */
  --r-maroon: #6e2433;     /* deep maroon */
  --r-teal: #4a7a8c;       /* dusty teal-blue (stage base) */
  --r-teal-deep: #3b6474;
  --r-cream-2: #f3d9a8;
  --r-bg: var(--r-teal);
  --r-outline: 3px solid var(--r-ink);
  --r-shadow: 6px 7px 0 var(--r-ink);
  --r-shadow-lg: 10px 12px 0 var(--r-ink);
  --r-radius: 16px;
  --r-font: "Inter", system-ui, sans-serif;
  --r-display: "Outfit", "Arial Black", system-ui, sans-serif;
  --r-ease-pop: cubic-bezier(.2, 1.25, .35, 1);
  --r-ease-stage: cubic-bezier(.22, 1, .36, 1);
}
```
Adjust the palette based on the actual UI and tested contrast. Use ink text on light
tiles (mustard/cream) and light text only on deep tiles (maroon/deep teal) that pass
WCAG (e.g. white on maroon ~8:1). Avoid light text on mid-tone teal for small text.
Decorative **loop-de-loop / concentric nested-arc** motifs (from the retro reference)
belong behind content as layered radial rings; never over readable text or the wheel.

## Stage background
- Use an energetic purple or blue base with **large radial circles, offset color wedges, and subtle spotlights**. Keep decorative geometry behind the content.
- Use pseudo-elements or lightweight SVG for rays, circles, and stage motifs; avoid high-frequency patterns under text.
- Give stage content a strong center axis; allow deliberate asymmetry in decorative corner shapes.

## Typography
- Display: very bold geometric sans, often uppercase; use `clamp(2rem, 5vw, 5rem)` for stage titles, `clamp(1.4rem, 2.8vw, 2.8rem)` for contestant names.
- Body and controls: readable UI sans. Use weight 600–800 for key controls.
- Prefer short, confident labels: `SPIN`, `YOU'RE UP`, `NEXT ROUND`, `RESULT`.
- Use `font-variant-numeric: tabular-nums` for scores, timers, and numeric wheel segments.
- Existing Outfit/Inter pairing is acceptable; do not add web fonts solely for this feature unless necessary.

## Components
- **Stage title plaque:** yellow or cream filled rounded rectangle with 3–4px ink outline, offset hard shadow, slightly rotated decorative accent behind (not the actual readable text).
- **Contestant nameplate:** saturated rectangular panel with bold text, strong outline, active contestant gets yellow burst or thicker outline; inactive contestants remain readable.
- **Primary button:** yellow fill, ink text, 3px ink border, hard offset shadow; hover lifts `translate(-2px,-2px)` with shadow expansion; active returns to baseline. Disabled loses shadow and visibly reduces saturation without relying only on opacity.
- **Secondary button:** cream or cyan fill with ink text and outline.
- **Alert/result banner:** full-width graphic strip or centered plaque with giant text; avoid toast-like micro UI for major game events.
- **Panels:** prefer one bold shape and divider lines rather than stacked translucent cards.

```css
.roulette-theme .roulette-action {
  min-height: 48px;
  padding: .75rem 1.25rem;
  border: var(--r-outline);
  border-radius: 12px;
  background: var(--r-yellow);
  color: var(--r-ink);
  box-shadow: var(--r-shadow);
  font: 800 1rem/1.1 var(--r-font);
  cursor: pointer;
  transition: transform 160ms ease, box-shadow 160ms ease;
}
.roulette-theme .roulette-action:hover:not(:disabled) {
  transform: translate(-2px, -2px);
  box-shadow: 8px 9px 0 var(--r-ink);
}
.roulette-theme .roulette-action:active:not(:disabled) {
  transform: translate(3px, 3px);
  box-shadow: 2px 3px 0 var(--r-ink);
}
.roulette-theme :focus-visible {
  outline: 3px solid var(--r-white);
  outline-offset: 4px;
}
@media (prefers-reduced-motion: reduce) {
  .roulette-theme *, .roulette-theme *::before, .roulette-theme *::after {
    animation-duration: .01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: .01ms !important;
    scroll-behavior: auto !important;
  }
}
```

## Composition guidance
- Stage at 16:9: wheel ~45–60% of available stage height, with title and contestant panels framing it. Avoid cropping on short projectors.
- Mobile: wheel max-width `min(88vw, 420px)` and use `aspect-ratio: 1`; put primary action in easy thumb reach below it.
- Use safe-area insets, fluid type, and minimum 44×44px touch targets.
- Decorative patterns can be bold, but text, wheel labels, and controls must always win the contrast hierarchy.
